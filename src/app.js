import {holdingInstrument,observedHoldings,retainsObservations} from './holding-observations.js';
import {bindHoldingsSetup} from './setup-ui.js';
import {mountDepotReview} from './flatex-depot-ui.js';
import {assertCSVPlan} from './csv-plan-audit.js';
import {closedCSVPositions,settlementView} from './csv-holdings.js';
import {hasCSVMarketPositions,loadCSVValuations,csvRefreshDue} from './csv-valuation.js';
import {previewImportBatchUndo,hasUnidentifiedImports} from './import-batch-undo.js';
import {cashMoveDraft} from './cash-transfer.js';
import {krakenOrderDocument} from './kraken-trades.js';
import {CSV_MAX_FILES,CSV_MAX_ROWS} from './csv-intake.js';
import {previewPortfolioRemoval} from './portfolio-removal.js';
import {bindAllocationPlan, etfRestoreHint} from './allocation-plan-ui.js';
import {appendOnboardingAccount} from './asset-wizard-core.js';
import {isDerivedQuoteText} from './journal-migration.js';
import {withRetainedFlatexDepot} from './flatex-net-settlement.js';
import {previewBookingCSV} from './booking-csv.js';
import {createMarketHeader} from './market-header.js';
import {overviewChartView,historyCardSamples,historyPeriodSummary,drawdownHistory,filteredBookingNet,localBenchmarkComparison,selectedLocalBenchmark} from './tab-summaries.js';
import {bindDialogDisclosure,bindInfoDialog,bindSecurityCatalog,createSectionViews,linkedDetailAnchor,linkedDetailPages} from './section-views.js';
import {units,exact as exactDecimal,div,SCALE} from './decimal.js';
import {createInstallHintPreference} from './install-hint-preference.js';
import {createSharedImportUI,csvIntakeMarkup,nativeImportPreview,onCSVFileDrop,showCSVIdentityReview} from './shared-import-ui.js';
import {bindNativeFlatexSourceContext} from './flatex-native.js';
import {flatexNativeSourceContextMarkup} from './flatex-native-ui.js';
import {inspectFlatexNetPairs} from './flatex-net-settlement.js';
import {setLoading} from './loading-ui.js';
import {clearAlphaCache} from './alpha-vantage.js';
import {assertLocalBackupFileSize,assertDriveBackupTextSize,localJSONBackupFile} from './backup-limits.js';
import {readPortfolioRecord,validateBackupImportUndo,readPortfolioBackupRecord,encryptLinkedPortfolioBackup,openLinkedPortfolioBackup,restoreLinkedPortfolioBackup} from './atomic-storage.js';
import {projectPlainBackup,PLAIN_BACKUP_NOTICE} from './plain-backup.js';
import {createOriginalRescue,ORIGINAL_RESCUE_FORMAT} from './original-rescue.js';
import {isEncryptedBackup,decryptBackup} from './crypto-backup.js';
import {portableWalletHistory} from './wallet-history-state.js';
import {installHeaderStatus} from './header-status.js';
import {blockedReasonsMarkup} from './blocked-reasons-ui.js';
import {flatexNativeMarkup,priorFlatexBindings,reviewNativeFlatexBindings,flatexNativeSimulationMarkup} from './flatex-native-ui.js';
import {inspectNativeFlatexSourceIdentities} from './import-identity.js';
import {inspectNativeFlatexOrderLinks} from './flatex-settlements.js';
import {canReviewSharedImport,mixedReviewTargets,selectedSourceConflict,createCSVAnalysis,draftSharedImportIdentity,planBookingFileSelection,displayProviderKey} from './shared-import.js';
import {bookingPurchaseEvidence,purchaseReceiptBookings,combineUnifiedBitcoinDocuments} from './unified-bitcoin.js';
import {bitpandaMarkup} from './bitpanda-preview-ui.js';
import {createBitpandaImportUI} from './bitpanda-import-ui.js';
import {confirmBitpandaImport} from './bitpanda-import.js';
import {previewLedgerLive} from './ledger-live.js';
import {ledgerLiveMarkup} from './ledger-live-ui.js';
import {krakenLedgerMarkup,krakenTradesComparisonMarkup} from './kraken-ledger-ui.js';
import {parseKrakenLedgerCSV} from './kraken-ledger.js';
import {KRAKEN_LEDGER_API_MAX_BYTES,parseKrakenLedgerResponse} from './kraken-ledger-api.js';
import {readCSVText} from './csv-records.js';
import {reconcileKrakenTradesCSV,reconcileKrakenTradesResponse} from './kraken-trades-api.js';
import {createKrakenImportUI} from './kraken-import-ui.js';
import {confirmKrakenImport,confirmKrakenWithdrawal} from './kraken-import.js';
import {accountEvidenceRows,accountEvidenceSummary,evidenceDates} from './account-evidence.js';
import {updateBookingSelection,bookingSelectionSummary,previewBookingChange,prepareBookingChange,canUndoBookingChange,prepareBookingUndo,bookingChangePermissions,bookingEditRequest,tradeReplayDestinations,previewBookingArchive,prepareBookingArchive,bookingRowsActionReasons} from './booking-management.js';
import {updatePositionSelection,positionSelectionSummary} from './position-selection.js';
import {historicalWealthView} from './historical-portfolio-value.js';
import {modeledWealthSeries} from './wealth-model-history.js';
import {historyDisplayEstimates,historyObservations} from './history-display-estimates.js';
import {structuredQualityReview,filterQualityReview} from './position-quality-review.js';
import {createTransferMatchingUI,transferDialogChoices} from './transfer-matching-ui.js';
import {bookingHistoryRows,historyAction} from './booking-history.js';
import {readSavedBookingFilter,SAVED_BOOKING_FILTER_KEY,writeSavedBookingFilter} from './saved-booking-filter.js';
import {linkedObjectBookingMarkup,bookingRowMarkup,createBookingHistoryUI,attachRowLongPress} from './booking-history-ui.js';
import {forecastAccountInterest} from './interest-account.js';
import {interestFormMarkup,interestTermsFromForm,bindInterestForm} from './interest-ui.js';
import {compareCurrentCashBalance} from './cash-reconciliation.js';
import {cashTermsFromForm,localToday} from './cash-terms.js';
import {cashTermsFormMarkup,bindCashTermsForm,cashTermsAccountHint,renderCashTermsOverview,renderMaturityDates,bindMaturityDayChange,
 HOLDINGS_REMINDER_KEY,HOLDINGS_SKIP_KEY,holdingsReminder,saveHoldingsReminder,
 CHECK_DATES_KEY,checkKinds,readCheckDates,saveCheckDateLocked,renderCheckDates,
 MATURITY_REMINDER_KEY,readMaturityPreference,saveMaturityPreference,nextMaturityReminder} from './cash-terms-ui.js';
import {specialChainHistory} from './special-chain-history.js';
import {createUnifiedBitcoinUI} from './unified-bitcoin-ui.js';
import {createWalletHistoryUI} from './wallet-history-ui.js';
import {validateWalletLinks,modelETFPlan,blankModel,load,persist,createProvider,createPosition,totalEUR,valueEUR,addBooking,gainSummary,backup,safeImport,defaultSettings,purgeLocalAppData,purgeLegacySnapshots,createAccount,suggestedAccountType,money,quant,escapeHTML,TYPES,uid,safeNumber} from './model.js';
import {POPULAR_COINS,coinCatalog,searchCatalog,cryptoPrices,exchangeRateQuote,historicalExchangeRate,walletBalance,discoverWallet,PUBLIC_EVM_NETWORKS,evmContractPrices,walletBalanceExact,coinQuoteFreshness} from './market.js';
import {euroFormatter,svg,overviewNavIcon,quoteDateLabel,calendarDateLabel,exactQuantityLabel} from './format.js';
import {positionIconName} from './position-icons.js';
import {installCredentialVisibility} from './credential-visibility.js';
import {createDialogDiscardGuard} from './dialog-discard.js';
import {canOpenModal,closeModal,configureModal,modalOpener,openModal,trackModalOpeners} from './modal.js';
import {economicFormGuidance} from './economic-form-ui.js';
import {balanceChartView,hasOverviewPortfolioData,wealthChangePresentation,renderProviderAccounts,drawInteractiveChart,attachChartInteractions} from './dashboard-ui.js';
import {CHART_PERIODS,chartPeriodDays,groupExtraWealthPeriods,layoutPeriodMore,bindPeriodMore,renderChartPeriodButtons,filterChartPeriod,syncChartPeriodButtons} from './chart-periods.js';
import {positionDetailMarkup,loadPositionDetail} from './position-detail-ui.js';
import {confirmedCashTransferGroups,linkedObjectBookings} from './position-bookings.js';
import {availablePositionPeriods} from './position-history.js';
import {cryptoFallbackQuote,defiLlamaContractKey} from './crypto-fallbacks.js';
import {parseHistoricalPriceCSV,parseLocalBenchmarkCSV,localBenchmarkId,validateLocalBenchmarks,benchmarkPriceTypes,vwceReference} from './historical-csv.js';
import {providerDirectory,providerSuggestions,providerExact,accountSuggestions,accountExact,suggestedAccountForProvider} from './onboarding-suggestions.js';
import {fetchSecurityQuote,marketSourceOptions} from './security-sources.js';
import {discoverSecurityListings,rankListings,listingCompatibility} from './security-discovery.js';
import {deriveBitcoinAddress,HD_ADDRESS_TYPES,scanBitcoinAccount} from './bitcoin-hd.js';
import {oldProviderQuote,valuationWarnings,valuationHeadline,valuationIssues} from './valuation-status.js';
import {formatAllocationShare,allocationBreakdown,instrumentAllocation,instrumentAllocationMarkup,instrumentValueLabel} from './allocation-ui.js';
import {belowActiveMinimum,searchAndSortPositions,positionListScope,positionValueThreshold,filterSmallPositionValues} from './position-search.js';
import {createAssetWizard} from './asset-wizard.js';
import {queryPublicInstruments,validatedPublicEndpoint} from './public-instruments-client.js';
import {refreshFrequency,refreshSettings,beginAutoRefresh,refreshScope,REFRESH_LOCK} from './refresh-frequency.js';
import {refreshFailures,refreshHeadline} from './refresh-ui.js';
import {diagnoseMarketSources,marketDiagnosticReport,marketSupplyReport} from './market-diagnostics.js';
import {displayQuotePrice,priceQuality,positionValueLabel,aggregateValuePresentation,valuationEvidenceLabels} from './quote-quality.js';
import {PortfolioStorage,MODE_KEY,MODE_VALUE} from './browser-portfolio-storage.js';
import {executeTransaction,TX_TYPES,OPENING_BOUNDARIES,bookingTypeLabel,validCalendarDate} from './transactions.js';
import {bookedAnnualOverview} from './booking-insights.js';
import {annualOverviewMarkup,compareAnnualInput} from './booking-insights-ui.js';
import {portfolioXirr,portfolioTwr,portfolioExternalFlows,ledgerIncomingCandidate,ledgerIncomingDayQuote,ledgerIncomingCoinId} from './performance.js';
import {capitalReferenceSeries} from './capital-flows.js';
import {bindPortfolioProjection} from './portfolio-projection-ui.js';
import {NETWORKS,getAdapter,validateAddress} from './blockchain-adapters.js';
import {DEFAULT_SOL_RPC,SOLANA_PUBLIC_FALLBACK,solanaRpcRead} from './solana-rpc.js';
import {updateScannedWalletPosition} from './wallet-scan-update.js';
import {normalizeWalletIdentifier,walletHoldingKey} from './wallet-identity.js';
import {registryCoin} from './asset-registry.js';
import {LINK_CONTRACT} from './link-explorer-evidence.js';
import {legacyQuoteDiscrepancies,verifiedCurrentQuote,applyVerifiedQuoteRepair} from './legacy-quote-audit.js';
import {STAKING_ASSETS,STAKING_MODES,lookupStakingAsset} from './staking-catalog.js';
import {partitionWalletAssets,walletTokenVisibility} from './wallet-visibility.js';
import {normalizeCSVNumber,previewCSV,importCSV} from './csv-import.js';
import {csvPreviewSummary,csvUndoReceipt,canUndoCSV,undoCSV} from './csv-batch.js';
import {prepareFlatexImport,FLATEX_MAPPING} from './flatex-import.js';
import {reconcileFlatexPositions,flatexCustodyAccounts} from './flatex-reconciliation.js';
import {pairFlatexSettlements} from './flatex-settlements.js';
import {auditFlatexSettlementAmounts,auditNativeFlatexSettlementAmounts} from './flatex-settlement-audit.js';
import {auditFlatexCashStatements,flatexCashAccountChoices} from './flatex-cash-audit.js';
import {exportFlatexAuditCSV} from './flatex-review-export.js';
import {prepareFlatexBackfillPreview,prepareNativeFlatexPreview} from './flatex-backfill.js';
import {invalidateUnverifiedFlatexBasis} from './flatex-cost-basis.js';
import {ECONOMIC_ROLES,VALUATION_MODES,validateEconomicPosition} from './defi.js';
import {rejectConnectionCopies,createCompleteBackup,unpackCompleteBackup,portableDrivePreferences,COMPLETE_BACKUP_KIND} from './complete-backup.js';
import {hasBackupPassword,configureBackupPassword,encryptWithBackupPassword,decryptPasswordBackup,isPasswordBackup,adoptBackupPassword} from './backup-vault.js';
import {openingCashInput} from './account-opening.js';
import {setPositionArchived,previewLinkedPortfolioRemoval} from './portfolio-edit-actions.js';
const installHintPreference=createInstallHintPreference();
let installPromptBusy=false,relatedInstallState='unknown',installCheckSequence=0;
const positionDetailRanges=new Map();
const portfolioStore=new PortfolioStorage();

let csvPrices=null,csvGeneration=0;
let model,loadFailure=null;try{model=await portfolioStore.initialize({deferNew:true});}catch(e){loadFailure=e;model=blankModel();}
const restoreReadbackHint='Import gespeichert. Um den aktuellen Stand zu prüfen, diesen Tab neu laden.';
class RestoreReadbackError extends Error{
 constructor(cause,warning){
  super([restoreReadbackHint,warning,cause?.message||String(cause)].filter(Boolean).join(' '),{cause});
 }
}
let headerStatus=null,lastStorageError='',lastDisplayError='';
let saving=false,recoveryDownloaded=false,recoveryOriginal=null;
let legacyBookingUndo=null;
let incomeYear='',incomeAccount='',incomeLimit=100;
let reviewKind='all',reviewAccount='',qualityReviewOpen=false,qualityReviewOrigin='positions',qualityReviewLimit=50;
let qualityReviewInitialIds=new Set();
let otherTabChangedPortfolio=false;
let bookingSelecting=false,selectedBookingIds=[],bookingMatchingIds=[],bookingChangeReceipt=null,directBookingPending=false;
let bookingAccount='';
let bookingDeleteClickAfter=0,bookingUndoClickAfter=0,bookingUndoPending=false;
let positionSelecting=false,selectedPositionIds=[],positionMatchingIds=[],positionArchiveView='active';
let renderedPositionDetail='';
let positionValueFilterRaw='',positionValueFilterExact='0',positionValueFilterError='';
let legacyAuditPerformed=false;let page='dashboard',filter='all',range='all',catalog=POPULAR_COINS.slice(),fullCatalog=false,editor=null,toastTimer=null,installPrompt=null,busy=false,positionLimit=100,bookingLimit=100,listingReviewOpen=false,listingReviewLimit=50;
const $=id=>document.getElementById(id), esc=escapeHTML;
const refreshPortfolioProjection=bindPortfolioProjection($('portfolioProjection'),()=>model);
const allocationPlanUI=bindAllocationPlan($('allocationPlan'),{getModel:()=>currentHoldings(),types:TYPES,
 canSave:()=>!saving&&!loadFailure&&!otherTabChangedPortfolio,
 getETFPlan:()=>modelETFPlan(model),getRevision:()=>portfolioStore.revision,
 commitETF:(plan,expectedRevision)=>save(undefined,{resetFilter:false,etfChange:{plan,expectedRevision,confirmed:true}}),
 commit:plan=>save({...model,settings:{...model.settings,allocationPlan:plan}},{resetFilter:false})});
const transferMatchingUI=createTransferMatchingUI({focusFallback:bookingTransferFocusFallback,getModel:()=>model,assertCurrent:async()=>{assertBookingWritable();await portfolioStore.assertCurrent();assertBookingWritable();},commit:async draft=>{assertBookingWritable();model=draft;await save();},onCreate:kind=>kind==='cash'?assetWizard.open({kind:'cash'}):openBooking(),canCreate:kind=>!$(kind==='cash'?'addWizard':'addBooking').disabled});
const bookingHistoryUI=createBookingHistoryUI({getModel:()=>model,getRevision:()=>portfolioStore.revision,assertCurrent:()=>portfolioStore.assertCurrent(),commit:draft=>save(draft,{resetFilter:false})});
async function commitWalletBookings(draft){
 const count=draft.bookings.length-model.bookings.length,revision=portfolioStore.revision;
 await saveBookingOperation(draft,count<0?'delete':'import',Math.abs(count));
 return !portfolioStore.isIndexedDB||portfolioStore.revision!==revision;
}
const walletHistoryUI=createWalletHistoryUI({getModel:()=>model,
 getRevision:()=>portfolioStore.revision,assertCurrent:()=>portfolioStore.assertCurrent(),
 readEthereumCheckpoint:()=>portfolioStore.readEthereumCheckpoint(),
 replaceEthereumCheckpoint:(revision,expected,next)=>portfolioStore.replaceEthereumCheckpoint(revision,expected,next),
 commitPrincipal:async(draft,baseline,revision)=>{
  assertBookingWritable();
  await portfolioStore.assertCurrent();
  assertBookingWritable();
  if(!portfolioStore.isIndexedDB||model!==baseline||portfolioStore.revision!==revision)throw Error('Datenstand geändert. Bitte erneut prüfen.');
  await saveBookingOperation(draft,'import',1);
 },
 commit:draft=>save(draft,{resetFilter:false}),commitBooking:commitWalletBookings});
const PAGES=[['dashboard','Übersicht','dashboard'],['history','Verlauf','history'],['positions','Positionen','positions'],['bookings','Buchungen','bookings'],['more','Mehr','more']];
const PAGE_DESCRIPTIONS={history:'Historische Werte und ihre Datenabdeckung ansehen.',positions:'Anlagen erfassen, Kurse aktualisieren und Wallets ergänzen.',bookings:'Käufe, Verkäufe, Einzahlungen und Rewards erfassen.',more:'Verwalte Konten, Datenquellen und Backups an einem Ort.'};
const colors=Object.fromEntries(Object.keys(TYPES).map(kind=>[kind,'var(--asset-'+kind+')']));
const types={broker:'Broker',bank:'Bank',wallet:'Wallet-Anbieter',other:'Sonstiges'};
const accountTypes={securities:'Wertpapierdepot',checking:'Giro- oder Verrechnungskonto',savings:'Tagesgeld oder Festgeld',exchange:'Kryptobörsenkonto',wallet:'Kryptowallet',other:'Sonstiges'};
const providerPresets=providerDirectory.map(p=>p.name);
function backupCounter(){try{return Number(localStorage.getItem('foliolab-open-unbacked-changes')||0);}catch{return 0;}}
function backupDone({created=true}={}){try{if(created)localStorage.setItem('foliolab-open-last-backup-at',new Date().toISOString());localStorage.setItem('foliolab-open-unbacked-changes','0');}catch{}renderBackupStatus();}
async function save(replacement,{resetFilter=true,csvImport,bookingOperation,confirmedSetup,undoBookingId,undoPreview,removal,importUndo,trackImportBatch,importBatchReversal,etfChange,walletChange,confirmedRestore=false,plainRestore=false,linkedRestore}={}){
 if(saving)throw Error('Ein Speichervorgang läuft bereits.');
 let committed=false;
 const displayFailure=error=>{lastDisplayError='Daten gespeichert. Anzeige konnte nicht vollständig aktualisiert werden: '+String(error?.message||error)+'. Änderung nicht erneut ausführen.';try{notify(lastDisplayError,true);}catch{}};
 saving=true;
 try{
  syncPortfolioState();
  if(isNewerPortfolioVersion())throw loadFailure;
  if(loadFailure)throw Error('Der gespeicherte Datenstand konnte nicht geladen werden. Bitte eine Sicherung wiederherstellen.');
  if(otherTabChangedPortfolio)throw Error('Portfolio wurde in einem anderen Tab geändert. Bitte diesen Tab neu laden, bevor du weitere Änderungen speicherst.');
  if(undoBookingId){
   replacement=await portfolioStore.undoBooking(undoBookingId,undoPreview);
   if(!replacement){renderBookingUndo();return false;}
  }else if(walletChange){
   await portfolioStore.saveWalletLink(walletChange.link,walletChange);
  }else if(etfChange)replacement=await portfolioStore.saveETFPlan(etfChange.plan,etfChange);
  else if(removal) replacement=await portfolioStore.removeItems(removal,bookingOperation.id);
  else if(importBatchReversal)replacement=await portfolioStore.reverseImportBatch(importBatchReversal.id,importBatchReversal.revision,bookingOperation);
  else if(linkedRestore){
   if(!portfolioStore.isIndexedDB||!confirmedRestore||portfolioStore.revision!==linkedRestore.expectedRevision)
    throw Error('Für Wallet-Verbindungen wird ein aktueller IndexedDB-Speicher benötigt.');
   await portfolioStore.assertCurrent();
   const record=await restoreLinkedPortfolioBackup(portfolioStore.db,{...linkedRestore,confirmedRestore:true});
   portfolioStore.rememberRecord(record);
   replacement.settings=record.settings;
  }else{
   const options={csvImport,bookingOperation,confirmedSetup,importUndo,trackImportBatch};
   if(plainRestore)options.plainRestore=true;
   if(confirmedRestore)options.confirmedRestore=true;
   const stored=await portfolioStore.save(replacement??model,options);
   if(trackImportBatch||(confirmedRestore&&stored))replacement=stored;
  }
  committed=true;
  if(walletChange){
   // A metadata revision leaves the economic model and its temporary
   // valuations intact. Keep only the source-list IDs across renders.
   if(csvPrices?.owner===model&&csvPrices.revision===walletChange.expectedRevision)csvPrices.revision=portfolioStore.revision;
   if(walletSourceState?.revision===walletChange.expectedRevision){
    if(walletChange.link)walletSourceState.ids.add(walletChange.link.positionId);
    else walletSourceState.ids.delete(walletChange.expectedLink.positionId);
    walletSourceState.revision=portfolioStore.revision;
   }
  }else{csvPrices=null;csvGeneration++;}
  if(csvImport===null)legacyBookingUndo=null;
  if(replacement){model=replacement;if(resetFilter)filter='all';}
  lastStorageError='';lastDisplayError='';
  try{localStorage.setItem('foliolab-open-unbacked-changes',String(Math.min(9999,backupCounter()+1)));}catch{}
  render();
  return true;
 }catch(error){
  if(committed){displayFailure(error);return;}
  if(walletChange?.action==='add'&&portfolioStore.bookingUndo&&/Wallet-Verknüpfung passt nicht eindeutig/.test(error.message))
   throw Error('Die aktive Rücknahme lässt diese Zuordnung nicht zu. Bei einer älteren Ersteinrichtung fehlt der Nachweis. Bitte den regulären Ablauf der Rücknahme abwarten und dann erneut öffnen.');
  if(/anderen Tab|Speichermodus/.test(String(error?.message)))otherTabChangedPortfolio=true;
  lastStorageError=error?.name==='QuotaExceededError'?'Browserspeicher voll. Letzte Änderung nicht gespeichert.':String(error?.message||error);
  if(isNewerPortfolioVersion(error))loadFailure=error;
  if(!loadFailure&&!importBatchReversal){try{model=await portfolioStore.reload();}catch(recoveryError){loadFailure=recoveryError;}}
  render();
  notify('Änderung nicht gespeichert: '+(error?.name==='QuotaExceededError'?'Browserspeicher voll. Bitte Backup erstellen.':String(error?.message||error)),true);
  throw error;
 }finally{saving=false;try{syncPortfolioState();if(page==='bookings'&&!loadFailure)renderBookingManagement();}catch(error){if(committed)displayFailure(error);else throw error;}}
}
function isNewerPortfolioVersion(error=loadFailure){return error?.code==='newer-portfolio-version';}
function renderMarketSupply(){
 const model=valuationView();
 const {status,evidence}=marketSupplyReport(model.settings,model.positions);
 $('marketSupplyStatus').textContent=status;
 const details=$('marketQuoteEvidence'),list=details.querySelector('ul');
 list.replaceChildren(...evidence.map(text=>{
  const item=document.createElement('li');item.textContent=text;return item;
 }));
 details.hidden=!evidence.length;
}
let undoNoticeEvents;
function notify(message,error=false){const box=$('toast');undoNoticeEvents?.abort();undoNoticeEvents=undefined;box.textContent=message;box.classList.toggle('toast-error',error);box.classList.remove('hidden');clearTimeout(toastTimer);toastTimer=setTimeout(()=>box.classList.add('hidden'),4600);}
function bookingOperationLabel(operation){
 if(operation.kind==='import'&&(operation.immediate||operation.count===undefined))return 'Import übernommen';
 if(operation.kind==='import-reversal')return 'Importstapel zurückgenommen';
 if(operation.kind==='edit')return operation.count>1?operation.count+' Buchungen geändert':'Buchung geändert';
 if(operation.kind==='delete'&&operation.target&&operation.count>1)
  return operation.count+' '+{position:'Positionen',account:'Konten',booking:'Buchungen'}[operation.target]+' gelöscht';
 if(operation.kind==='delete'&&operation.target)return {account:'Konto gelöscht',position:'Position gelöscht',booking:'Buchung gelöscht'}[operation.target];
 if(operation.kind==='delete')return operation.count>1?operation.count+' Buchungen gelöscht':'Buchung gelöscht';
 return operation.count?operation.count+(operation.count===1?' Buchung importiert':' Buchungen importiert'):'Bestand oder Belege aktualisiert';
}
function bookingUndoDetails({kind,id,count,immediate}){
 // Current account assignments do not establish the provider at the time of the change.
 if(kind==='import'){
  const batch=model.csvSourceState?.batches?.find(b=>b.id===id);
  if(!batch&&!immediate&&count===0)return '';
  const members=new Set(batch?.bookings);
  if(!count||batch?.count!==count||members.size!==count)return 'Umfang nicht belegt';
  for(const b of model.bookings)if(b.importSource&&b.journalEntryId)members.delete(b.id);
  if(members.size)return 'Umfang nicht belegt';
 }else if(kind!=='import-reversal'||!count)return '';
 return count+(count===1?' Buchung':' Buchungen');
}
function renderBookingUndo(){
 const operation=currentBookingUndo();
 const available=operation&&!loadFailure&&!otherTabChangedPortfolio;
 $('bookingUndo').hidden=!available;
 if(available){
  const {kind,createdAt}=operation,time=new Date(createdAt);
  const details=bookingUndoDetails(operation);
  const action=kind==='import'&&details?'Import übernommen':bookingOperationLabel(operation);
  $('bookingUndoTime').textContent=createdAt>0&&Number.isFinite(time.getTime())?' · '+time.toLocaleString('de-AT',{dateStyle:'short',timeStyle:'medium'}):'';
  $('bookingUndoKind').textContent=action+(details?' · ':'');
  $('bookingUndoDetails').textContent=details;
 }
 for(const [target,id] of [['position','positionUndo'],['account','accountUndo']]){
  const control=$(id);
  control.hidden=!available||operation.target!==target;
  if(!control.hidden)control.querySelector('button').textContent=target==='position'?'Positionslöschung rückgängig':'Kontolöschung rückgängig';
 }
}
function currentBookingUndo(){
 return portfolioStore.isIndexedDB?portfolioStore.bookingUndo:
  canUndoCSV(model,legacyBookingUndo?.receipt)?legacyBookingUndo:null;
}
async function undoBookingAction(id,event){
 if(saving||bookingUndoPending||directBookingPending||event?.detail&&(event.detail>1||performance.now()<bookingUndoClickAfter))return;
 if(!id||currentBookingUndo()?.id!==id){
  renderBookingUndo();
  notify('Diese Rücknahme ist abgelaufen oder bereits verbraucht.',true);
  return;
 }
 bookingUndoPending=true;
 try{
  assertBookingWritable();
  let committed;
  if(portfolioStore.isIndexedDB){
   const operation=currentBookingUndo();
   const undoPreview=operation.kind==='import'&&operation.count===0?await portfolioStore.previewSetupUndo(id):undefined;
   if(undoPreview?.removedLinks&&!confirm('Ersteinrichtung rückgängig machen? Alle dabei angelegten Positionen und ihre Wallet-Verbindungen ('+undoPreview.removedLinks+') werden entfernt. Das Portfolio ist danach leer.'))return;
   assertBookingWritable();
   committed=await save(undefined,{resetFilter:false,undoBookingId:id,undoPreview});
  }else{
   const draft=structuredClone(model);
   undoCSV(draft,legacyBookingUndo.receipt);
   committed=await save(draft,{resetFilter:false});
   legacyBookingUndo=null;renderBookingUndo();
  }
  if(committed)bookingUndoClickAfter=performance.now()+450;
  notify(committed?'Buchungsänderung rückgängig gemacht.':'Diese Rücknahme ist abgelaufen oder bereits verbraucht.',!committed);
  (page==='more'?$('moreAccounts'):page==='positions'?$('pageTitle'):$('bookingUndo').hidden?$('openCSVImport'):$('undoBookingAction')).focus({preventScroll:true});
 }catch(error){notify((otherTabChangedPortfolio?'Rücknahme gesperrt. ':'')+error.message,true);}
 finally{bookingUndoPending=false;}
}
async function saveBookingOperation(draft,kind,count=1,message,bookingId,{trackImportBatch=false,confirmedSetup=false}={}){
 const operation={id:uid(),kind,count,...(bookingId?{bookingId}:{}),...(message==='Import übernommen'?{immediate:true}:{})};
 if(portfolioStore.isIndexedDB)await save(draft,{resetFilter:false,bookingOperation:operation,csvImport:null,trackImportBatch,confirmedSetup});
 else{
  const before=JSON.stringify(model);
  await save(draft,{resetFilter:false});
  legacyBookingUndo={...operation,createdAt:Date.now(),receipt:csvUndoReceipt(before,model)};
 }
 bookingChangeReceipt=null;
 renderBookings();
 if(!operation.immediate)showOperationUndo(operation,message);
 return operation;
}
function showOperationUndo(operation,message,{persistent=false,linked=false}={}){
 notify((message||bookingOperationLabel(operation))+' · ');
 const undo=document.createElement('button');
 undo.type='button';undo.className='toast-undo';undo.textContent='Rückgängig';
 undo.addEventListener('click',event=>void undoBookingAction(operation.id,event));
 if(linked){
  const toast=$('toast'),events=new AbortController(),options={signal:events.signal};
  undoNoticeEvents=events;
  let remaining=7000,started,hovered=false;
  const pause=()=>{
   clearTimeout(toastTimer);
   if(started!==undefined){remaining=Math.max(0,remaining-(performance.now()-started));started=undefined;}
  };
  const resume=()=>{
   if(hovered||document.activeElement===undo||started!==undefined)return;
   started=performance.now();
   toastTimer=setTimeout(()=>{toast.classList.add('hidden');events.abort();},remaining);
  };
  clearTimeout(toastTimer);
  toast.classList.add('linked-undo-notice');
  events.signal.addEventListener('abort',()=>toast.classList.remove('linked-undo-notice'));
  toast.addEventListener('pointerenter',event=>{if(event.pointerType!=='touch'){hovered=true;pause();}},options);
  toast.addEventListener('pointerleave',()=>{hovered=false;resume();},options);
  undo.addEventListener('focus',pause,options);
  undo.addEventListener('blur',()=>queueMicrotask(()=>{if(!events.signal.aborted)resume();}),options);
  resume();
 }else if(persistent)clearTimeout(toastTimer);
 else undo.addEventListener('blur',()=>{toastTimer=setTimeout(()=>$('toast').classList.add('hidden'),4600);});
 if(!linked)undo.addEventListener('focus',()=>clearTimeout(toastTimer));
 $('toast').append(undo);
}

function empty(message){return `<div class="empty">${esc(message)}</div>`;}
function options(values,selected){return values.map(([id,label])=>`<option value="${esc(id)}" ${id===selected?'selected':''}>${esc(label)}</option>`).join('');}
function field(label,name,val='',type='text',attributes=''){return `<label class="field"><span>${label}</span><input name="${name}" type="${type}" value="${esc(val)}" ${attributes}></label>`;}
const sectionViews=createSectionViews({nav:$('sectionNav'),title:$('pageTitle'),description:$('pageDescription')});
function linkedDetailId(kind,hash=location.hash){
 if(kind==='position'&&page==='positions'&&!hash&&typeof history.state?.asset==='string')return history.state.asset;
 const prefix='#'+kind+'-detail=';
 if(!hash.startsWith(prefix))return '';
 try{return decodeURIComponent(hash.slice(prefix.length));}catch{return '';}
}
function routeHash(destination){
 if(destination==='more'&&catalogRoute())return location.hash;
 return Object.keys(linkedDetailPages).some(kind=>linkedDetailPages[kind]===destination&&linkedDetailId(kind))?location.hash:sectionHash(destination);
}
function catalogRoute(){
 return ['#securityCatalog','#securityCatalogHeading','#wizardDirectoryImport','#catalogSheet'].includes(location.hash);
}
function sectionHash(destination){
 if(destination==='more'&&location.hash==='#csvHistory')return '#moreSources';
 if(destination==='more'&&catalogRoute())return '#catalogEntry';
 if(destination==='more'&&['#localDataSafetyHelp','#dataPrivacyNotes'].includes(location.hash))return '#morePrivacy';
 if(destination==='more'&&['#deviceDisplay','#toggleFullscreen'].includes(location.hash))return '#moreData';
 if(destination==='more'&&linkedDetailId('account'))return '#moreAccounts';
 if(destination==='bookings'&&linkedDetailId('booking'))return '#bookingPanel';
 return sectionViews.resolve(destination,location.hash.slice(1))?location.hash:'';
}
const phoneLayout=matchMedia('(max-width:720px)');
function placeDataStatus(){
 const link=$('dataStatusLink'),focused=document.activeElement===link;
 (phoneLayout.matches?$('mobileBrandRow'):document.querySelector('.brand-actions')).append(link);
 if(focused)link.focus({preventScroll:true});
}
placeDataStatus();
phoneLayout.addEventListener('change',placeDataStatus);
const historyMetric=$('historyValueMetric');
// Keep the same controls, market cache and disclosures across breakpoints.
const wideOverview=matchMedia('(min-width:1100px)');
function placeMarket(){
 const panel=$('marketPanel'),allocation=$('allocationHead');
 if(wideOverview.matches&&!panel.hidden){
  document.querySelector('.dashboard-history').after(panel);
  $('miniReview').before(allocation);
 }else if(panel.parentElement!==$('overviewModes')){
  $('overviewModes').append(panel);
  $('historyValueMetric').before(allocation);
 }
}
const marketHeader=createMarketHeader(placeMarket);
wideOverview.addEventListener('change',placeMarket);
const bookingActions=$('openCSVImport').parentElement;
const bookingActionsHome=bookingActions.parentElement;
const positionActions=$('addWizard').parentElement;
const positionActionsHome=positionActions.parentElement;
const accountCommands=$('accountCommands'),accountActionsHome=accountCommands.parentElement;
function placeListSummary(){
 if(page!=='positions'&&positionActions.parentElement!==positionActionsHome)positionActionsHome.append(positionActions);
 if(page!=='bookings'&&bookingActions.parentElement.matches('.booking-header-actions'))bookingActionsHome.append(bookingActions);

}
function mobileMenuPinned(){
 return phoneLayout.matches&&scrollY>0&&$('mobileHeader').getBoundingClientRect().bottom<=1;
}
function scrollToPageStart(compact){
 const top=compact?Math.max(0,$('mobileHeader').getBoundingClientRect().bottom+scrollY):0;
 window.scrollTo({top,behavior:'instant'});
}
historyMetric.addEventListener('click',event=>{
 const button=event.target.closest('[data-history-unit]');
 if(button){historyUnit=button.dataset.historyUnit;renderHistory();}
});
trackModalOpeners();
document.querySelectorAll('[data-summary-icon]').forEach(node=>{node.innerHTML=svg(node.dataset.summaryIcon,17);});
bindInfoDialog($('historyInfoToggle'),$('historyCardInfo'));
// Firefox can dispatch link activation by Enter with a nonzero click count.
const isNonPointerActivation=event=>event.pointerType===''||event.detail===0;
document.addEventListener('click',event=>{
 if(!event.target.closest('#mobileHeader,#sourceOverview,#dataStatusLink,#datesBackup'))return;
 const button=event.target.closest('button,a[data-summary-route]');if(!button)return;
 const {kind,summaryRoute}=button.dataset;
 if(summaryRoute){
  if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
  event.preventDefault();
  go('more',{section:'#'+summaryRoute});
  if(button===$('dataStatusLink')){
   $('dataStatusTitle').focus({preventScroll:true});
   $('dataStatusTitle').scrollIntoView({block:'nearest'});
   return;
  }
  if(isNonPointerActivation(event)){
   const destination=$('sectionNav').querySelector('[aria-current="page"]')||$('pageTitle');
   destination.tabIndex=destination.tagName==='A'?0:-1;
   destination.focus({preventScroll:true});
  }
  return;
 }
 if(!kind)return;
 positionKind=positionKind===kind?'':kind;qualityReviewOpen=false;positionLimit=100;renderPositions();
 document.querySelector('[data-kind="'+kind+'"]')?.focus({preventScroll:true});
});
$('summaryMonth').addEventListener('change',event=>{
 bookingMonth=event.target.value;
 bookingLimit=100;
 renderBookings();
});
function hasJournalBookings(){return Boolean(model.bookings.length||model.journalEntries.some(entry=>['adjust','correction'].includes(entry.type)));}
function syncSectionViews(id=sectionHash(page).slice(1)){
 syncMaturityDates(id==='moreDates');
 const hasBookings=hasJournalBookings();
 const empty=page==='history'?!model.positions.length&&!hasBookings:page==='bookings'&&!hasBookings;
 sectionViews.show(page,empty?'':id,PAGES.find(entry=>entry[0]===page)[1],PAGE_DESCRIPTIONS[page]||'',{empty});
}
function showRoute({focus=false}={}){
 const compact=mobileMenuPinned();
 if(page!=='dashboard')marketHeader.leave();
 if(page!=='history'||sectionHash(page)==='#localBenchmark'){
  closeModal($('historyCardInfo'),{restoreFocus:false});
  historyOptionsDialog.close({restoreFocus:false});
 }
 historyCalendarDialog.close({restoreFocus:false});
 placeListSummary();
 $('mobileHeader').dataset.section=page;
 document.documentElement.dataset.tab=page;
 const id=sectionHash(page).slice(1);
 if(id!=='moreData')$('historyRecoveryOptions').open=false;
 if(page==='history'&&location.hash==='#snapshotManager')history.replaceState(null,'',location.pathname+location.search);
 syncSectionViews(id);
 const returnToCoverage=$('returnToCoverage');
 if(returnToCoverage&&!history.state?.coveragePosition){
  renderHistoricalPriceCSVTools(returnToCoverage.dataset.previousPosition);
 }
 if(page==='more'&&id==='catalogEntry'){
  if(catalogRoute())history.replaceState(null,'',location.pathname+location.search+'#catalogEntry');
  securityCatalog.refresh();
 }
 if(page==='history'&&id==='localBenchmark'&&!loadFailure){
  renderLocalBenchmark(selectedHistoryPeriod(wealthView().projection.days));
 }
 for(const badge of document.querySelectorAll('#systemHeader [data-summary-route],#sourceOverview [data-summary-route]')){
  if(page==='more'&&badge.dataset.summaryRoute===id)badge.setAttribute('aria-current','location');
  else badge.removeAttribute('aria-current');
 }
 if(id==='historyCoverage'&&model.positions.length){
  const summary=$('historyCoverage').querySelector('summary');
  summary.scrollIntoView({block:'start'});
  if(focus)summary.focus({preventScroll:true});
 }else if(focus){
  scrollToPageStart(compact);
  const target=$('sectionNav').querySelector('[aria-current="page"]')||(page==='history'&&$('historyStartTitle'))||$('pageTitle');
  target.tabIndex=target.tagName==='A'?0:-1;target.focus({preventScroll:true});
 }
}
function enterSection(section,{focus=true}={}){
 const url=location.pathname+location.search+'#'+section.id;
 if(url!==location.pathname+location.search+location.hash)history.pushState(null,'',url);
 const compact=!focus&&mobileMenuPinned();
 showRoute({focus});
 if(!focus)scrollToPageStart(compact);
}
document.querySelector('.skip-to-content').addEventListener('click',event=>{
 if(event.ctrlKey||event.metaKey||event.altKey||event.shiftKey)return;
 // Native fragment navigation can trigger popstate and focus the page title again.
 event.preventDefault();
 if(!routeHash(page)&&location.hash!=='#mainContent')history.pushState(null,'','#mainContent');
 const main=$('mainContent');
 main.focus({preventScroll:true});
 main.scrollIntoView({block:'start',behavior:'instant'});
});
$('sectionNav').addEventListener('keydown',event=>{
 const links=[...event.currentTarget.children],index=links.indexOf(event.target);
 if(index<0)return;
 const next={ArrowLeft:(index+links.length-1)%links.length,ArrowRight:(index+1)%links.length,Home:0,End:links.length-1}[event.key];
 if(next===undefined)return;
 event.preventDefault();links[next].focus();
});
function followSectionLink(event){
 const link=event.target.closest('a[href]');
 if(!link||event.ctrlKey||event.shiftKey||event.metaKey||event.altKey||event.button!==0)return;
 event.preventDefault();
 const returnId=page==='more'&&link===$('sectionParent')?location.hash.slice(1):'';
 const focus=page!=='more'||link===$('sectionParent')||isNonPointerActivation(event);
 enterSection($(link.hash.slice(1)),{focus});
 if(returnId){
  const entry=$(returnId)?.querySelector(':scope > summary');
  entry?.focus();
 }
}
$('sectionNav').addEventListener('click',followSectionLink);
$('sectionParent').addEventListener('click',followSectionLink);
$('performanceCashflows').addEventListener('click',event=>{
 if(event.ctrlKey||event.shiftKey||event.metaKey||event.altKey||event.button!==0)return;
 event.preventDefault();go('bookings');enterSection($('bookingPanel'));
});
$('historyCoverageBody').addEventListener('click',event=>{
 const link=event.target.closest('a');
 if(!link||event.ctrlKey||event.shiftKey||event.metaKey||event.altKey||event.button!==0)return;
 event.preventDefault();
 if(link.id==='capitalCompareHelp'){enterSection($('performanceDetails'));return;}
 if(link.hasAttribute('data-history-holdings')){go('positions',{focusTitle:true});return;}
 if(link.dataset.coveragePosition){
  // A manually opened disclosure may not have a fragment yet. Keep one Back step.
  history.replaceState(history.state,'',location.pathname+location.search+'#historyCoverage');
  go('more',{section:'#marketSettings',coveragePosition:link.dataset.coveragePosition});
  $('priceCSVPosition').focus();
  return;
 }
 go('more');enterSection($('marketSettings'));
 const prices=$('historicalPriceTools');prices.open=true;
 const summary=prices.querySelector('summary');summary.focus();
});
document.addEventListener('click',event=>{
 const trigger=event.target.closest('details[data-view-title]>summary');
 if(!trigger)return;
 event.preventDefault();enterSection(trigger.parentElement);
});
let restoredUrl='';
window.addEventListener('popstate',()=>{
 if(editor?.nativeCSVPreview&&$('editDialog').open&&!editorSubmitting){
  editor.routeChanged=true;
  closeModal($('editDialog'),{restoreFocus:false});
 }
 const restored=new URLSearchParams(location.search).get('page')||'dashboard';
 const fromCoverageCSV=page==='more'&&$('returnToCoverage')&&restored==='history'&&location.hash==='#historyCoverage';
 // Returning to the list also removes a deep-linked row outside its filters.
 if(restored!==page||routeHash(restored)!==sectionHash(restored)||restored==='positions'&&renderedPositionDetail)
  go(restored,{restore:true,section:routeHash(restored)});
 const back=restored==='dashboard'&&history.state?.returnAsset;
 const target=back&&$('providerOverview').querySelector('.asset-jump[data-position-id="'+CSS.escape(back)+'"],[data-position-id="'+CSS.escape(back)+'"] .asset-jump');
 if(target){
  for(let parent=target.parentElement;parent;parent=parent.parentElement)if(parent.matches('details'))parent.open=true;
  target.focus();
 }else if(!focusLinkedDetail())showRoute({focus:true});
 restoredUrl=location.href;
 // Chromium can clear the restored summary focus just after popstate.
 if(fromCoverageCSV){
  const summary=document.activeElement,url=location.href;
  if(summary.matches('#historyCoverage[open]>summary'))requestAnimationFrame(()=>{
   if(location.href===url&&page==='history'&&document.activeElement===document.body&&
      summary===document.querySelector('#historyCoverage[open]>summary')&&
      !summary.closest('[hidden],[inert]')&&summary.getClientRects().length)
    summary.focus({preventScroll:true});
  });
 }
});
window.addEventListener('hashchange',()=>{
 if(location.hash==='#mainContent')return;
 if(sectionHash(page)||restoredUrl!==location.href){
  const url=location.href,focusBeforeFrame=document.activeElement;
  requestAnimationFrame(()=>{
   if(location.href===url)showRoute({focus:document.activeElement===focusBeforeFrame});
  });
 }
 restoredUrl='';
});
function go(next,{review=false,section='',restore=false,focusTitle=false,asset='',coveragePosition=''}={}){
 const compact=mobileMenuPinned();
 const previousPage=page,originPage=document.activeElement?.closest('.page');
 qualityReviewOpen=next==='positions'&&review;
 if(!PAGES.some(x=>x[0]===next))next='dashboard';
 page=next;
 document.querySelectorAll('.page').forEach(x=>x.classList.toggle('active',x.id===next+'Page'));
 document.querySelectorAll('[data-page]').forEach(x=>{const active=x.dataset.page===next;x.classList.toggle('active',active);x.setAttribute('aria-current',active?'page':'false');});
 const url=location.pathname+(next==='dashboard'?'':`?page=${next}`)+section;
 if(url!==location.pathname+location.search+location.hash){
  if(restore)history.replaceState(null,'',url);else history.pushState(asset?{asset}:coveragePosition?{coveragePosition}:null,'',url);
 }
 showRoute();
 render();
 if(focusTitle||(previousPage!==next&&originPage)){
  $('pageTitle').tabIndex=-1;
  $('pageTitle').focus({preventScroll:true});
 }
 if(focusTitle){
  // Firefox can apply a queued focus scroll after the logo's Enter handler.
  requestAnimationFrame(()=>{
   if(page===next&&document.activeElement===$('pageTitle'))window.scrollTo({top:0,left:0,behavior:'instant'});
  });
 }else scrollToPageStart(compact&&next!=='dashboard');
 if(asset||section.includes('-detail='))focusLinkedDetail();
}
function initNav(){const build=(mobile=false)=>PAGES.map(([key,label,ico])=>`<button type="button" data-page="${key}" aria-label="${label}">${key==='dashboard'?overviewNavIcon(mobile?'mobile':'desktop'):svg(ico)} <span>${label}</span></button>`).join('');$('sidebarNav').innerHTML=build();$('mobileNav').innerHTML=build(true);document.querySelectorAll('[data-history-icon]').forEach(el=>{el.innerHTML=svg(el.dataset.historyIcon,17);});$('refreshIcon').innerHTML=svg('refresh',17);$('folderIcon').innerHTML=svg('folder',26);$('settingsGear').innerHTML=svg('gear',19);$('accountsIcon').innerHTML=svg('bank',19);$('securityIcon').innerHTML=svg('shield',19);document.querySelectorAll('[data-page]').forEach(btn=>btn.addEventListener('click',()=>go(btn.dataset.page)));document.querySelectorAll('[data-go]').forEach(control=>control.addEventListener('click',event=>{
 if(control.matches('a[href]')){
  if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||event.button!==0)return;
  event.preventDefault();
 }
 go(control.dataset.go,{focusTitle:control.matches('a.logo')});
}));const initial=new URL(location.href).searchParams.get('page')||'dashboard';go(initial,{restore:true,section:routeHash(initial)});}
function recoveryControlAllowed(control){
 if(control.matches('[data-page],[data-header-status],[data-install-action],.header-status-dialog button,.icon-close')||
    ['reloadPortfolio','cancelDialog','closeDialog','wizardClose','wizardPrev'].includes(control.id))return true;
 if(isNewerPortfolioVersion())return control.matches('#pwaUpdateNotice > button');
 return Boolean(control.closest('#rescueDialog'))||['downloadRaw','recoverBackup','backupFile','driveRestoreLocal'].includes(control.id);
}
// Only display calculations see temporary provider data. All edits, CAS,
// backups, matching and Undo continue to use the canonical model.
function valuationView(){
 return csvPrices?.owner===model&&csvPrices.revision===portfolioStore.revision&&!otherTabChangedPortfolio?
  csvPrices.view:model;
}
async function refreshCSVView({manual=false}={}){
 const owner=model,revision=portfolioStore.revision,generation=++csvGeneration;
 const enabled=refreshFrequency(model.settings.autoRefresh)!=='off';
 const online=navigator.onLine&&location.protocol==='https:';
 const isCurrent=()=>owner===model&&revision===portfolioStore.revision&&generation===csvGeneration&&
  !saving&&!loadFailure&&!otherTabChangedPortfolio&&enabled===(refreshFrequency(model.settings.autoRefresh)!=='off');
 let due=false;
 async function publish(result){
  if(!result||!isCurrent())return;
  await portfolioStore.assertCurrent();
  if(!isCurrent())return;
  csvPrices={...result,owner,revision,enabled,online,due};
  if(page==='more'){
   // Refresh only display evidence. Keep open disclosures, controls and focus intact.
   const evidence=renderDataStatus();
   for(const entry of $('providerSettings').querySelectorAll('[data-account-evidence]')){
    const row=evidence.get(entry.dataset.accountEvidence);
    if(row)entry.querySelector('.account-evidence-body ul').innerHTML=accountFactsMarkup(row);
   }
  }
  // Rendering the booking list here would replace its one-shot accessible
  // confirmation (and could move focus away from the import button).
  if(document.querySelector('dialog[open]')||positionSelecting)return;
  if(['dashboard','history','positions'].includes(page))render();
  else syncPortfolioState();
 }
 try{
  if(!hasCSVMarketPositions(owner))return;
  if(enabled&&online){
   try{due=manual||await csvRefreshDue(owner);}catch{/* a failed local quota check cannot authorize requests */}
  }
  const result=await loadCSVValuations(owner,{enabled,online:online&&due,isCurrent,progress:publish});
  await publish(result);
 }catch{
  if(isCurrent()){
   const status=$('csvValuationStatus');
   status.hidden=false;status.textContent='Kursprüfung nicht verfügbar. Buchungen bleiben gespeichert.';
  }
 }
}
// This display preference contains no account data and never writes a
// portfolio revision. History and all journal operations keep the full scope.
const settlementKey='foliolab.showCSVSettlements';
let showSettlements=false;
try{showSettlements=sessionStorage.getItem(settlementKey)==='1';}catch{/* tab memory only */}
const settlementToggle=$('accountSettlements');
function currentHoldings(){
 return observedHoldings(settlementView(valuationView(),showSettlements));
}
function offlineValueHint(positions){
 const hint='Offline · lokale Daten';
 let commonDate;
 for(const p of positions){
  const {state}=priceQuality(p);
  if(state==='ignored')continue;
  const date=state==='missing'?'':quoteDateLabel(p.quoteAsOf);
  if(commonDate!==undefined&&date!==commonDate)return hint+' · Kursstände je Position';
  commonDate=date;
 }
 return commonDate===undefined?hint:hint+' · Kursstand '+(commonDate||'unbekannt');
}
function showDashboardValue(aggregate,onlySettlements=false){
 if(onlySettlements){
  $('dashboardValueLabel').textContent='Aktueller Wert';
  $('totalValue').textContent='–';
  $('totalHint').textContent='Keine eingeblendeten Positionen.';
  return;
 }
 const label=aggregate.allUnknown?'Vermögen nicht bewertet':aggregate.missing?'Bekannte Teilsumme':'Gesamtvermögen';
 $('dashboardValueLabel').textContent=label;
 $('totalValue').textContent=aggregate.value;
 const note=aggregate.note||'',prefix=label+' · ';
 const offline=globalThis.navigator?.onLine===false?offlineValueHint(currentHoldings().positions):'';
 $('totalHint').textContent=[offline,note.startsWith(prefix)?note.slice(prefix.length):note].filter(Boolean).join(' · ');
}
function syncPortfolioState(){
 const model=valuationView();
 const csvStatus=$('csvValuationStatus');
 const state=csvPrices?.view===model?csvPrices:null;
 csvStatus.hidden=!state||Boolean(loadFailure);
 if(state){
  const reason=!state.enabled?'Automatische Kurse sind aus. Unter Mehr → Quellen aktivieren.':
   !state.online?'Offline oder keine sichere Verbindung. Lokale Kurse bleiben verfügbar.':
   !state.due?'Automatischer Abruf pausiert.':state.loading?'Kursabfrage läuft …':
   state.missingIds.length?state.missingIds.length+' Zuordnungen unter Positionen prüfen.':
   state.current<state.total?'Kursquelle unter Mehr prüfen oder lokale Kurse importieren.':'';
  const current=state.total?state.current+' von '+state.total+' Positionen mit bestätigtem Kurs · ':'';
  csvStatus.textContent='CSV · '+current+state.histories+(state.histories===1?' Kursreihe':' Kursreihen')+
   ' in dieser Sitzung. '+(state.fxOpen?state.fxOpen+(state.fxOpen===1?' EUR-Umrechnung offen. ':' EUR-Umrechnungen offen. '):'')+reason;
  if(!state.loading&&state.enabled&&state.online){
   const retry=document.createElement('button');
   retry.className='link-button';retry.type='button';retry.textContent='CSV-Kurse prüfen';
   retry.addEventListener('click',()=>{retry.disabled=true;void refreshCSVView({manual:true});});
   csvStatus.append(' ',retry);
  }
 }
 const unavailable=Boolean(loadFailure),conflict=otherTabChangedPortfolio;
 const readbackFailed=loadFailure instanceof RestoreReadbackError;
 document.body.classList.toggle('restore-readback-failed',readbackFailed);
 document.body.classList.toggle('portfolio-unavailable',unavailable);
 document.body.classList.toggle('portfolio-conflict',conflict);
 const status=unavailable?'Speicher nicht verfügbar':conflict?'Datenstand veraltet':saving?'Wird gespeichert …':lastStorageError?'Speicherfehler · letzte Änderung nicht gespeichert':lastDisplayError?'Daten gespeichert · Anzeige prüfen':'Portfolio lokal gespeichert';
 // The existing status is visible only while saving or when action is needed.
 $('sidebarPortfolioStatus').hidden=!(unavailable||conflict||saving||lastStorageError||lastDisplayError);
 $('localPortfolioStatus').textContent=status;
 $('mobilePortfolioStatus').textContent=unavailable?'Speicher nicht verfügbar':conflict?'Datenstand veraltet':saving?'Wird gespeichert …':lastStorageError?'Speicherfehler · letzte Änderung nicht gespeichert':lastDisplayError?'Daten gespeichert · Anzeige prüfen':'Lokal gespeichert';
 headerStatus?.refresh();
 $('portfolioStorageState').textContent=readbackFailed?restoreReadbackHint:unavailable?'Speicher nicht verfügbar. Keine Änderungen gespeichert.':conflict?'Datenstand veraltet. Bitte neu laden.':portfolioStore.isIndexedDB?'Transaktionale IndexedDB aktiv':'Bisheriger Browser-Speicher aktiv';
 if(conflict||unavailable)syncMaturityDates($('moreDates').open);
 if(unavailable){
  $('totalValue').textContent='–';$('totalHint').textContent='Portfolio derzeit nicht lesbar.';$('dashboardChange').textContent='–';$('dashboardChangeHint').textContent='Portfolio derzeit nicht lesbar.';$('dashboardReview').hidden=true;
  $('onboarding').classList.add('hidden');
  $('providerSettings').textContent='Anbieter und Konten derzeit nicht verfügbar.';
  for(const id of ['dashboardPage','historyPage','positionsPage','bookingsPage']){
   const pageNode=$(id);if(!pageNode.querySelector('.portfolio-unavailable-message')){
    const message=document.createElement('p');message.className='empty portfolio-unavailable-message';
    message.textContent=isNewerPortfolioVersion()?loadFailure.message:readbackFailed?restoreReadbackHint:'Portfolio derzeit nicht lesbar. Sichere zuerst die Originaldaten und verwende dann die kontrollierte Wiederherstellung oben.';pageNode.prepend(message);
   }
  }
  showRecoveryNotice();
  document.querySelectorAll('.page button,.page input,.page select,.page textarea,dialog[open] button,dialog[open] input,dialog[open] select,dialog[open] textarea').forEach(control=>{
   if(!recoveryControlAllowed(control)&&!control.disabled){control.dataset.recoveryDisabled='true';control.disabled=true;}
  });
 }else{
  const scoped=settlementView(model),available=scoped!==model;
  settlementToggle.closest('.csv-settlements').hidden=!available;
  settlementToggle.checked=showSettlements;
  const view=observedHoldings(showSettlements?model:scoped);
  showDashboardValue(aggregateValuePresentation(view.positions,totalEUR(view),money),available&&!view.positions.length);
  document.querySelectorAll('.portfolio-unavailable-message').forEach(node=>node.remove());
  document.querySelectorAll('[data-recovery-disabled]').forEach(control=>{control.disabled=false;delete control.dataset.recoveryDisabled;});
 }
}
function render(){syncPortfolioState();if(loadFailure)return;
 syncSectionViews();
 if(page!=='bookings')renderBookingUndo();
 switch(page){case 'dashboard':renderDashboard();break;case 'history':renderHistory();break;case 'positions':renderPositions();break;case 'bookings':renderBookings();break;case 'more':renderSettings();break;}syncPortfolioState();}
function openQualityReview(){
 if(!qualityReviewOpen){qualityReviewOrigin=page;qualityReviewInitialIds=new Set(valuationIssues(currentHoldings()).map(i=>i.id));reviewKind='all';reviewAccount='';qualityReviewLimit=50;}
 go('positions',{review:true});
 $('qualityReviewHeading').focus({preventScroll:true});
}
function closeQualityReview(){
 const origin=qualityReviewOrigin==='dashboard'?'dashboard':'positions';go(origin);
 const target=origin==='dashboard'?(!$('dashboardReview').hidden?$('dashboardReview'):null):$('mobileContext').querySelector('[data-filter="__review"]');
 if(target)target.focus({preventScroll:true});else{$('pageTitle').tabIndex=-1;$('pageTitle').focus({preventScroll:true});}
}
const reviewLabels={missing:'Fehlende Kurse',outdated:'Veraltete Kursdaten',derived:'Abgeleitete Bewertungen',review:'Unklare Kursstände'};
function reviewCountsMarkup(counts){return Object.entries(reviewLabels).filter(([key])=>counts[key]).map(([key,label])=>'<span><strong>'+counts[key]+'</strong> '+label+'</span>').join('');}
function renderQualityReview(review,items){
 $('positionOverview').hidden=qualityReviewOpen;$('qualityReviewPanel').hidden=!qualityReviewOpen;
 if(!qualityReviewOpen){$('qualityReviewList').replaceChildren();$('qualityReviewMore').replaceChildren();return;}
 $('qualityReviewIntro').textContent=review.affectedCount+' betroffene Position'+(review.affectedCount===1?'':'en')+' · aktive und archivierte Anlagen. Jede Position zählt einmal, auch bei mehreren Hinweisen.';
 const historyCount=review.groups.filter(g=>g.issues.some(i=>i.category==='history')).length;
 const exactCount=review.groups.filter(g=>g.issues.some(i=>i.action==='review-legacy-quote')).length;
 $('qualityReviewSummary').innerHTML='<div><h3>Aktuelle Bewertung: '+review.valuation.length+' Positionen</h3><div class="quality-review-counts">'+(reviewCountsMarkup(review.counts)||'<span>Keine Bewertungshinweise</span>')+'</div></div>'+
  '<div><h3>Kursquellen</h3><p>'+review.quoteSummary.counts.confirmed+' von '+review.quoteSummary.total+' relevanten Wertpapier- und Kryptopositionen bestätigt. '+(review.quoteSummary.total-review.quoteSummary.counts.confirmed)+' nicht bestätigt.</p></div>'+
  '<div><h3>Historie und Präzision</h3><p>'+(historyCount||exactCount?historyCount+' Positionen mit Historienhinweisen · '+exactCount+' mit abweichenden Anzeige- und Exaktkursen.':'Keine zusätzlichen Hinweise.')+'</p></div>';
 const remaining=new Set(review.valuation.map(i=>i.id)),resolved=[...qualityReviewInitialIds].filter(id=>!remaining.has(id)).length,newCount=[...remaining].filter(id=>!qualityReviewInitialIds.has(id)).length;
 const configuredSecurity=Boolean(model.settings.alphaVantageKey||model.settings.marketstackKey||(model.settings.eodhdWorkerEndpoint&&model.settings.eodhdWorkerAccessToken));
 const canRefresh=model.positions.some(p=>p.wallet?.enabled||(p.kind==='crypto'&&(p.coinId||defiLlamaContractKey(p)))||(['etf','stock','fund'].includes(p.kind)&&p.symbol&&configuredSecurity)||p.currency!=='EUR');
 $('qualityReviewSourceActions').innerHTML=canRefresh?'<button type="button" class="btn outline" data-action="refresh-quality-sources" '+(busy||saving||editorSubmitting||otherTabChangedPortfolio||!navigator.onLine?'disabled':'')+'>Kurse und Wallet-Bestände aktualisieren</button><p class="small-help">Verwendet die eingerichteten Quellen für das gesamte Portfolio. Bestätigte Kurse und öffentliche Wallet-Bestände werden wie in der Positionsübersicht gespeichert.</p>':'<p class="small-help">Keine automatische Quelle eingerichtet. Kursdaten an der Position prüfen; Kurszugänge findest du unter „Mehr“.</p>';
 $('qualityReviewRefreshStatus').textContent=busy?'Kurse und Wallet-Bestände werden abgefragt …':$('priceInfo').textContent;
 $('qualityReviewRefreshErrors').hidden=$('refreshErrorDetails').classList.contains('hidden');
 $('qualityReviewRefreshErrorText').textContent=$('refreshErrorDetails').textContent;
 $('qualityReviewProgress').textContent=resolved+' von '+qualityReviewInitialIds.size+' Positionen haben seit Öffnen keinen Bewertungshinweis mehr.'+(newCount?' '+newCount+' neue Bewertungshinweise.':'')+' Änderungen werden nach dem Speichern neu geprüft.';
 const positions=new Map(model.positions.map(p=>[p.id,p])),issuesById=new Map(review.valuation.map(i=>[i.id,i.type]));
 const ordered=items.slice().sort((a,b)=>Number(issuesById.has(b.id))-Number(issuesById.has(a.id))||positions.get(a.id).name.localeCompare(positions.get(b.id).name,'de-AT'));
 $('qualityReviewList').innerHTML=ordered.length?ordered.slice(0,qualityReviewLimit).map(group=>{
  const p=positions.get(group.id),account=model.accounts.find(a=>a.id===p.accountId),provider=model.providers.find(a=>a.id===p.providerId);
  const issues=group.issues.filter(i=>reviewKind==='all'||i.category===reviewKind);
  const actions=[...new Map(issues.map(i=>[i.action,i])).values()];
  return '<article class="quality-review-card" data-review-position="'+esc(p.id)+'"><h3>'+esc(p.name)+'</h3><p class="small-help">'+esc([provider?.name,account?.name,p.archived?'Archiviert':null].filter(Boolean).join(' · '))+'</p><ul>'+issues.map(i=>'<li><strong>'+esc(i.label)+'</strong><span>'+esc(i.source)+(i.asOf?' · '+esc(dateLabel(i.asOf.slice(0,10))):' · Kein belegter Zeitpunkt')+'</span></li>').join('')+'</ul>'+
   '<p class="small-help">Kursquelle: '+esc(p.quoteSource||'Nicht angegeben')+' · Kursstand: '+esc(p.quoteAsOf?dateLabel(p.quoteAsOf.slice(0,10)):'Nicht angegeben')+'</p>'+
   valuationEvidenceLabels(p).map(label=>'<p class="small-help">'+esc(label)+'</p>').join('')+
   '<div class="quality-review-actions">'+actions.map(i=>'<button type="button" class="btn outline" data-action="'+esc(i.action)+'" data-id="'+esc(p.id)+'" aria-label="'+esc(i.actionLabel+' für '+p.name)+'">'+esc(i.actionLabel)+'</button>').join('')+'</div></article>';
 }).join(''):empty(review.groups.length?'Keine Positionen für diese Prüffilter.':'Aktuell keine Prüfhinweise.');
 $('qualityReviewMore').innerHTML=ordered.length>qualityReviewLimit?'<button type="button" class="btn outline" data-action="more-quality-review">Weitere '+Math.min(50,ordered.length-qualityReviewLimit)+' Positionen anzeigen</button>':'';
}
let historyUnit='eur',positionKind='',bookingMonth=null;
const share=value=>new Intl.NumberFormat('de-AT',{maximumFractionDigits:2}).format(value)+' %';
function summaryButton(attribute,value,label,active){
 return '<button type="button" '+attribute+'="'+esc(value)+'" aria-pressed="'+active+'">'+label+'</button>';
}
function renderAllocationHead(alloc,aggregate){
 const slices=alloc.slices;
 $('allocationHead').hidden=!slices.length&&!alloc.liabilities;
 $('allocationHead').innerHTML='<div class="summary-bar" aria-hidden="true">'+slices.map(()=>'<i></i>').join('')+'</div>'+
  '<div class="summary-classes">'+slices.map(s=>'<span><small><i></i>'+esc(s.name)+'</small><b>'+esc(money(s.value))+'</b><small>'+esc(aggregate.missing?'–':formatAllocationShare(s.percent))+'</small></span>').join('')+'</div>'+
  (alloc.liabilities?'<small>Verbindlichkeiten: '+esc(money(alloc.liabilities))+'</small>':'');
 const bars=$('allocationHead').querySelectorAll('.summary-bar i');
 const dots=$('allocationHead').querySelectorAll('.summary-classes i');
 slices.forEach((slice,index)=>{
  bars[index].style.flex=String(slice.percent);
  bars[index].style.backgroundColor=dots[index].style.backgroundColor=colors[slice.key];
 });
}
function renderPositionHead(scope,review,model){
 $('addWallet').hidden=model.positions.length===0;
 const context=$('mobileContext');
 if(!model.positions.length){
  if(positionActions.parentElement.closest('.position-start-pill'))return;
  context.innerHTML='<div class="entry-header position-start"><div><strong class="entry-title">0 Positionen</strong><small class="entry-prompt">Bereit für deine ersten Positionen</small></div><div class="position-start-pill"></div></div>';
  context.querySelector('.position-start-pill').append(positionActions);
  return;
 }
 if(positionActions.parentElement!==positionActionsHome)positionActionsHome.append(positionActions);
 const counts=new Map();
 for(const p of scope)counts.set(p.kind,(counts.get(p.kind)||0)+1);
 const classes=Object.entries(TYPES).filter(([kind])=>counts.has(kind));
 const bar=classes.length?'<div class="position-count-bar" aria-hidden="true">'+classes.map(()=>'<i></i>').join('')+'</div>':'';
 context.innerHTML='<div class="summary-line"><strong>'+countLabel(scope.length,'Position','Positionen')+'</strong><small>'+model.providers.length+' Anbieter</small>'+
  '<button type="button" class="summary-review" data-filter="__review" data-action="toggle-quality-review" aria-controls="qualityReviewPanel" aria-pressed="'+qualityReviewOpen+'">'+(review.length?'⚠ '+review.length+' prüfen':'Prüfbereich')+'</button></div>'+bar+
  '<div class="position-legend" role="group" aria-label="Anzahl nach Anlageklasse · Klasse filtern">'+classes.map(([kind,label])=>summaryButton('data-kind',kind,'<i></i>'+counts.get(kind)+' '+esc(label),positionKind===kind)).join('')+'</div>';
 const segments=context.querySelectorAll('.position-count-bar i');
 for(const [index,button] of context.querySelectorAll('[data-kind]').entries()){
  const kind=button.dataset.kind;
  segments[index].style.flexGrow=String(counts.get(kind));
  segments[index].style.backgroundColor=button.querySelector('i').style.backgroundColor=colors[kind];
 }
}
const bookingHeaderMonth=new Intl.DateTimeFormat('de-AT',{month:'short',year:'numeric',timeZone:'UTC'});
function renderBookingHead(rows,emptyJournal,incomeRecords){
 const context=$('mobileContext');
 let summary=context.querySelector('.booking-summary');
 if(!summary){
  context.replaceChildren($('bookingHeaderTemplate').content.cloneNode(true));
  summary=context.firstElementChild;
 }
 const actions=summary.querySelector('.booking-header-actions');
 actions.hidden=emptyJournal;
 if(!emptyJournal&&bookingActions.parentElement!==actions)actions.append(bookingActions);
 const count=countLabel(rows.length,'Buchung','Buchungen');
 const period=bookingMonth?bookingHeaderMonth.format(new Date(bookingMonth+'-01T12:00:00Z')):'Alle';
 summary.querySelector('.booking-scope').textContent=emptyJournal?'0 Buchungen':count+' · '+period;
 summary.querySelector('.booking-prompt').hidden=!emptyJournal;
 summary.querySelector('.booking-metrics').hidden=emptyJournal;
 if(emptyJournal)return;
 const net=filteredBookingNet(rows,incomeRecords);
 for(const element of summary.querySelectorAll('[data-booking-net]')){
  const amount=net[element.dataset.bookingNet];
  element.textContent=amount===null?'–':(amount>0n?'+':amount<0n?'−':'')+euroFormatter.format(exactDecimal(amount<0n?-amount:amount));
  element.title=amount===null?'EUR-Betrag für diese Auswahl unvollständig':'';
 }
}
function renderHistoryRange(samples,basis){
 const target=$('historyRange');
 target.hidden=samples.length<2;
 if(target.hidden)return;
 let low=Infinity,high=-Infinity,last;
 for(const sample of samples){
  const raw=sample.totalEURExact??sample.total;
  last=Number(raw);
  if(raw==null||raw===''||!Number.isFinite(last)){target.hidden=true;return;}
  low=Math.min(low,last);
  high=Math.max(high,last);
 }
 const label=basis==='model'?'Modellspanne':basis==='partial'?'Spanne des Teilportfolios':'Vermögensspanne';
 if(high===low){
  target.textContent='Tief = Hoch · '+money(low);
  target.removeAttribute('title');
  return;
 }
 const position=100*(last-low)/(high-low);
 target.innerHTML='<small>'+label+'</small><div class="range-track" aria-hidden="true"><i></i></div>'+
  '<div class="range-limits"><span>Tief '+esc(money(low))+'</span><span>Hoch '+esc(money(high))+'</span></div>'+
  '<span class="visually-hidden">Letzter Wert '+esc(money(last))+'</span>';
 target.querySelector('.range-track i').style.left=position+'%';
 target.title='Letzter Wert im Zeitraum: '+money(last);
}
function updateConnectionTiles(){
 $('systemAccountCount').textContent=model.providers.length+' Anbieter · '+countLabel(model.accounts.length,'Konto','Konten');
 const s=model.settings;
 const sources=[['CoinGecko (ohne Schlüssel verfügbar)',true],['Alpha Vantage',Boolean(s.alphaVantageKey)],['Marketstack',Boolean(s.marketstackKey)],['EODHD',Boolean(s.eodhdWorkerEndpoint&&s.eodhdWorkerAccessToken)]];
 const label=$('headSources'),button=label.parentElement;
 const active=sources.filter(([,on])=>on).length;
 button.dataset.state=active===sources.length?'configured':'partial';
 label.textContent='Kurse '+active+'/'+sources.length;
 button.title=sources.map(([key,on])=>key+': '+(on?'eingerichtet':'aus')).join(' · ');
 button.setAttribute('aria-label',label.textContent+' · '+button.title);

 const workers=[s.publicInstrumentEndpoint,s.eodhdWorkerEndpoint&&s.eodhdWorkerAccessToken];
 const workerCount=workers.filter(Boolean).length;
 $('optionalConnectionStatus').textContent=workerCount?workerCount+' eingerichtet':'Nicht eingerichtet';
 const solanaRpc=(s.solanaRpc||DEFAULT_SOL_RPC).replace(/\/$/,'');
 const publicSolanaRpc=solanaRpc===DEFAULT_SOL_RPC||solanaRpc===SOLANA_PUBLIC_FALLBACK;
 const chains=[
  [publicSolanaRpc?'Solana-RPC (öffentlich)':'Solana-RPC (eigener Zugang)',true],
  ['Etherscan',Boolean(s.etherscanKey)],
  ['BNB Smart Chain (Explorer: BscScan) · BEP-20-Zugang',Boolean(s.binplorerKey)]
 ];
 const chainCount=chains.filter(([,on])=>on).length;
 const workerBadge=$('headWorkers'),chainBadge=$('headChains');
 workerBadge.textContent=`Worker ${workerCount}/${workers.length}`;
 workerBadge.parentElement.dataset.state=workerCount?'configured':'default';
 workerBadge.parentElement.title='Eingerichtete Such- und Kurs-Worker';
 workerBadge.parentElement.setAttribute('aria-label',workerBadge.textContent+' · Such- und Kurs-Worker');
 chainBadge.textContent=`Chains ${chainCount}/${chains.length}`;
 chainBadge.parentElement.dataset.state=chainCount===chains.length?'configured':'partial';
 chainBadge.parentElement.title=chains.map(([name,on])=>name+': '+(on?'eingerichtet':'aus')).join(' · ');
 chainBadge.parentElement.setAttribute('aria-label',chainBadge.textContent+' · '+chainBadge.parentElement.title);
}
function countLabel(count,singular,plural){
 return count+' '+(count===1?singular:plural);
}
const miniPreference='foliolab-open-overview-period';
let miniRange='all';
try{
 const saved=localStorage.getItem(miniPreference);
 if(CHART_PERIODS.wealth.some(period=>period.value===saved))miniRange=saved;
}catch{}
$('miniChartPeriods').addEventListener('click',event=>{
 const selected=event.target.closest('button')?.dataset.miniRange;
 if(!CHART_PERIODS.wealth.some(period=>period.value===selected))return;
 miniRange=selected;
 try{localStorage.setItem(miniPreference,selected);}catch{}
 renderOverviewChart();
});
$('miniReview').addEventListener('click',()=>{
 if(!model.positions.length){go('positions',{focusTitle:true});return;}
 go('history',{section:'#historyCoverage'});
 showRoute({focus:true});
});
function renderPeriodChange(wealth,visible){
  const days=wealth.projection.days;
  const change=wealth.basis==='reconstructed'&&days[0]?.totalEURExact===null
    ?{value:'–',note:'Für den Beginn des Zeitraums fehlt eine vollständige Bewertung.',delta:null}
    :wealthChangePresentation(wealth,visible,money,dateLabel,{period:true,coverageDays:days});
  $('dashboardChange').dataset.direction=change.delta===null?'unknown':change.delta.startsWith('-')?'down':change.delta==='0'?'flat':'up';
  $('dashboardChange').textContent=change.value;$('dashboardChangeHint').textContent=change.note;
}
function manualHoldingsAction(account){
 const offer=manualHoldings(account);
 if(!offer)return '';
 return '<button type="button" class="link-button" data-action="add-holdings"'+
  (account?' data-id="'+esc(account.id)+'" aria-label="Bestand ergänzen · '+esc(account.name+offer.qualifier)+'"':'')+'>Bestand ergänzen'+esc(offer.qualifier||'')+'</button>';
}
function renderDashboard(){
 const model=currentHoldings();
 const total=totalEUR(model);const aggregate=aggregateValuePresentation(model.positions,total,money);showDashboardValue(aggregate,!model.positions.length&&valuationView().positions.length>0);
  const review=structuredQualityReview(model),chip=$('dashboardReview');
  chip.hidden=!review.groups.length;
  $('dashboardReviewLabel').textContent=review.groups.length+' Position'+(review.groups.length===1?'':'en')+' prüfen';
  chip.setAttribute('aria-label',$('dashboardReviewLabel').textContent+' · Prüfbereich öffnen');
  const hasPortfolioData=hasOverviewPortfolioData(valuationView())||hasJournalBookings();
  $('dashboardEntry').toggleAttribute('data-filled',hasPortfolioData);
  $('onboarding').classList.toggle('hidden',hasPortfolioData);
  manualHoldings.syncEntry(hasPortfolioData);
  marketHeader.welcome();

  $('dashboardPage').querySelector('.dashboard-history [data-go="history"]').hidden=!hasPortfolioData;
  $('dashboardPage').querySelector('.dashboard-providers [data-go="positions"]').hidden=!model.positions.length;
   const wealth=wealthView();
  const alloc=allocationBreakdown(model,valueEUR,TYPES);
  renderAllocationHead(alloc,aggregate);
  const expanded=new Set([...$('providerOverview').querySelectorAll('details[open][data-provider-id]')].map(x=>x.dataset.providerId));
  const expandedPositions=new Set([...$('providerOverview').querySelectorAll('details[open][data-position-id]')].map(x=>x.dataset.positionId));
  const cashOverviewOpen=Boolean($('cashTermsOverview')?.open);
  $('providerOverview').innerHTML=renderProviderAccounts(model,money,valueEUR,esc,expanded,expandedPositions,manualHoldingsAction);
  $('liquidityOverview').innerHTML=renderCashTermsOverview(model,esc,{open:cashOverviewOpen});

  renderOverviewChart(wealth);
}
function renderOverviewChart(wealth=wealthView()){
 const model=valuationView();
 const auto=wealthBasis==='auto'?wealth:historicalWealthView(model,'auto');
 const view=overviewChartView(auto);
 const curve=balanceChartView(view,model,showSettlements);
 const samples=historyCardSamples(curve.samples);
 const data=filterChartPeriod(samples,'wealth',miniRange);
 const chart=$('miniChart'),card=chart.closest('.dashboard-history'),periods=$('miniChartPeriods');
 const empty=!$('onboarding').classList.contains('hidden');
 const available=samples.length>=2;
 const days=filterChartPeriod(curve.projection.days,'wealth',miniRange);
 const partial=curve.basis==='partial';
 const incomplete=partial||days.some(day=>day.totalEURExact===null);
 card.hidden=!empty&&!available;
 $('miniReview').hidden=empty||available&&!incomplete;
 $('miniReview').textContent=(available?'Verlaufsdaten lückenhaft':'Verlaufsdaten fehlen')+' · Prüfen →';
 if(available&&!periods.childElementCount)periods.innerHTML=renderChartPeriodButtons('wealth','data-mini-range',miniRange);
 if(!available)periods.replaceChildren();
 syncChartPeriodButtons(periods,'data-mini-range',miniRange);
 const scope=[partial?'Bekannte Teilsumme · kein Gesamtwert':view.samples[0]?.scopeLabel,curve!==view?'Bestandskurve ohne CSV-Verrechnungskonten':''].filter(Boolean).join(' · ');
 $('miniScope').hidden=!scope;
 $('miniScope').textContent=scope;
 card.querySelector('.dashboard-change').hidden=!available||data.length<2;
 renderPeriodChange({...curve,projection:{days}},data);
 chart.setAttribute('aria-label',(scope||view.label)+' in Euro');
 if(empty){
  const intro='Sobald deine erste Position erfasst ist oder Daten importiert sind, entsteht hier automatisch dein Vermögensverlauf.';
  chart.innerHTML=hasOverviewPortfolioData(model)?'<p class="empty-note">'+intro+'</p>':
   '<div class="portfolio-start-card"><p>'+intro+'</p><ul>'+
   '<li>'+svg('history',18)+'<div><strong>Vermögensentwicklung</strong><span>Verfolge die Entwicklung deines Gesamtvermögens.</span></div></li>'+
   '<li>'+svg('chart-no-axes-combined',18)+'<div><strong>Wertveränderung</strong><span>Erkenne Anstiege und Rückgänge auf einen Blick.</span></div></li>'+
   '<li>'+svg('asset-fund',18)+'<div><strong>Vermögensaufteilung</strong><span>Die Zusammensetzung deines Portfolios steht im Übersichtsheader.</span></div></li>'+
   '</ul></div>';
 }else if(!available){
  chart.replaceChildren();
 }else if(data.length<2){
  chart.innerHTML='<p class="chart-zero">Zu wenige Werte in diesem Zeitraum. Wähle einen längeren Zeitraum oder Max.</p>';
 }else{
  chart.innerHTML=drawChart(data,null,'auto',[],false,true);
 }
 attachChartInteractions(chart);
}
function showPositionDetail(id,requestChart=false){
 const model=valuationView();
  const p=model.positions.find(x=>x.id===id);
  const mount=[...$('positionList').querySelectorAll('[data-position-detail]')].find(el=>el.dataset.positionDetail===id);
  if(positionSelecting||!p||!mount||!mount.closest('details.holding-expand')?.open)return;
  const days=positionDetailRanges.get(id)||30;
  const previous=mount.querySelector('.position-period-popover[open]');
  if(previous)closeModal(previous,{restoreFocus:false});
  const display=observedHoldings(model).positions.find(x=>x.id===id);
  mount.innerHTML=positionDetailMarkup(display,model,{esc,money,quant,precise:true})+
   '<button type="button" class="link-button" data-action="edit-position" data-id="'+esc(p.id)+'">Bearbeiten</button>'+
   '<button type="button" class="danger-link position-direct-remove" aria-label="'+esc(p.name+' löschen')+'" data-action="delete-position" data-id="'+esc(p.id)+'">Position löschen</button>';
  const tools=mount.querySelector('.position-period-more');
  if(tools){
   const controller=bindDialogDisclosure(tools,tools.querySelector('dialog'));
   if(previous)controller.show();
  }
  void loadPositionDetail(p,model,mount,{days,requestChart,esc,money,dateLabel});
}
// Calendar dates keep their day even if the device time zone changes while the app stays open.
const dateLabelFormatter=new Intl.DateTimeFormat('de-AT',{day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'});
function dateLabel(date){const d=new Date(date+'T12:00:00Z');return Number.isNaN(d.getTime())?date:dateLabelFormatter.format(d);}
let wealthBasis='auto',wealthKey='',wealthCached;
function wealthView(){
 const model=valuationView();
 const key=JSON.stringify([new Date().toISOString().slice(0,10),wealthBasis,model.positions,model.accounts,model.holdingObservations,model.openingPositions,model.journalEntries,model.bookings,model.walletHistory,model.priceHistories,model.csvSessionHistories,model.csvSessionFX,model.snapshots,model.externalCashFlows]);if(key!==wealthKey){wealthCached=historicalWealthView(model,wealthBasis);wealthKey=key;}return wealthCached;}
const historyBasisPreference='foliolab-open-history-basis';
let modelHistorySelected=false,modelHistoryKey='',modelHistoryCached;
let historyChartStyle='auto';
let historyEstimateKey='',historyEstimateCache=[];
try{
 modelHistorySelected=localStorage.getItem(historyBasisPreference)==='model';
}catch{}
function selectHistoryBasis(value){
 modelHistorySelected=value==='model';
 if(!modelHistorySelected)wealthBasis=value;
 try{
  if(modelHistorySelected)localStorage.setItem(historyBasisPreference,'model');
  else localStorage.removeItem(historyBasisPreference);
 }catch{}
 if(!modelHistorySelected)renderDashboard();
 renderHistory();
}
function drawRelativeHistory(gain,display,connectObservations){
 if(gain.points.length<2)return empty(gain.raw?'Für die prozentuale Wertänderung fehlt ein positiver Startwert.':gain.reason||'Zwei belegte Renditewerte erforderlich.');
 return drawInteractiveChart(gain.points,{money:share,esc,dateLabel,axisDateLabel:calendarDateLabel,edgeDates:true,axisFormat:share,display,connectObservations,disjoint:gain.points.some(point=>point.breakBefore)});
}
function drawChart(samples,comparison=null,display='auto',estimates=[],connectObservations=false,edgeDates=false){return samples.length?drawInteractiveChart(samples,{money,esc,dateLabel,axisDateLabel:edgeDates?calendarDateLabel:dateLabel,edgeDates,comparison,display,estimates,connectObservations,disjoint:samples.some(s=>s.breakBefore)}):'<p class="chart-zero">Historische Kurse oder Bestandsnachweise fehlen. Öffne die Historie einer Position, um ihre Nachweise zu prüfen.</p>';}


let calendarMonth=null,calendarSelection=[];
function calendarDayKey(year,zeroBasedMonth,day){return year+'-'+String(zeroBasedMonth+1).padStart(2,'0')+'-'+String(day).padStart(2,'0');}
function renderHistoryCalendar(){
 const grid=$('historyCalendarGrid');if(!grid)return;
 if(!calendarMonth)calendarMonth=(wealthView().projection.days.at(-1)?.date||new Date().toISOString().slice(0,10)).slice(0,7);
 const [year,month]=calendarMonth.split('-').map(Number);
 const offset=(new Date(year,month-1,1).getDay()+6)%7;
 const count=new Date(year,month,0).getDate();
 const marked=new Set(wealthView().projection.days.filter(day=>day.totalEURExact!==null).map(day=>day.date));
 const [from,to]=calendarSelection;
 const cells=Array(offset).fill('<span class="history-calendar-empty" aria-hidden="true"></span>');
 $('historyCalendarMonth').textContent=new Date(year,month-1,1).toLocaleDateString('de-AT',{month:'long',year:'numeric'});
 for(let day=1;day<=count;day++){
  const key=calendarDayKey(year,month-1,day),stored=marked.has(key);
  const inRange=Boolean(from&&key>=from&&key<=(to||from));
  cells.push('<button type="button" data-calendar-day="'+key+'" class="history-calendar-day'+(stored?' has-valuation':'')+(inRange?' selected':'')+'" aria-pressed="'+inRange+'" aria-label="'+key+(stored?' · Bewertung vorhanden':'')+'">'+day+(stored?'<span class="history-calendar-dot" aria-hidden="true"></span>':'')+'</button>');
 }
 grid.innerHTML=cells.join('');
 $('historyCalendarHint').textContent=calendarSelection.length===2?calendarSelection.join(' – '):calendarSelection.length===1?'Start: '+calendarSelection[0]+' · Endtag wählen':'Starttag und Endtag wählen · Punkte markieren bewertete Tage.';
}
function shiftHistoryCalendar(months){
 if(!calendarMonth)calendarMonth=(wealthView().projection.days.at(-1)?.date||new Date().toISOString().slice(0,10)).slice(0,7);
 const [year,month]=calendarMonth.split('-').map(Number);
 const d=new Date(year,month-1+months,1);
 calendarMonth=calendarDayKey(d.getFullYear(),d.getMonth(),1).slice(0,7);
 renderHistoryCalendar();
}
function renderHistoryCard(model,samples,data,basis){
 const relative=historyUnit==='percent';
 const usable=historyCardSamples(data);
 const gain=historyPeriodSummary(model,usable,basis,{incomingEstimates:true});
 const last=usable.at(-1),first=usable[0];
 const hasPeriod=usable.length>=2;
 const firstRun=!model.positions.length&&!hasJournalBookings();
 $('historyEntryPrompt').hidden=!firstRun;
 historyMetric.querySelector('.summary-units').hidden=!last;
 const signed=(value,format)=>value==null?'–':(value>0?'+':'')+format(value);
 const percent=value=>share(value*100);
 const rateText=result=>(result.estimated&&result.rate!==null?'≈ ':'')+signed(result.rate,percent);
 const notes=[];
 const changeLabel=gain.flowsOpen?'Wertänderung (Geldflüsse offen)':'Wertänderung';
 if(gain.raw)notes.push('Differenz der gespeicherten Vermögensstände. Ein- und Auszahlungen können darin enthalten sein.');
 let leftLabel='',left='',rightLabel='',right='',net='';
 if(!last){
  leftLabel=data.length?'Bewertung offen':'Keine Bewertung im Zeitraum';
  if(data.length)notes.push('Für die vorhandenen Tage fehlt eine bestätigte Gesamtbewertung.');
 }else{
  const kind={partial:'Teilvermögen',model:'Modellwert'};
  leftLabel=(kind[basis]||(last.scopeLabel?'Teilbestand':'Gesamtvermögen'))+' am '+calendarDateLabel(last.date);
  left=money(Number(last.totalEURExact??last.total));
  if(hasPeriod){
   const explainResult=!relative&&gain.bridge?.opening!=null&&!gain.incomingEstimated;
   rightLabel=(explainResult?'Anlageergebnis seit ':'Seit ')+calendarDateLabel(first.date);
   right=relative?rateText(gain):(gain.incomingEstimated&&gain.gain!=null?'≈ ':'')+signed(gain.raw?gain.change:gain.gain,money);
   if(explainResult){
    // The verified bridge includes transfers of assets as well as cash.
    const {start,end,opening,closing}=gain.bridge;
    let incoming=0n,outgoing=0n;
    for(const flow of portfolioExternalFlows(model)){
     if(flow.date<=start||flow.date>end)continue;
     const amount=units(flow.amountExactEUR);
     if(amount>0n)incoming+=amount;else outgoing-=amount;
    }
    notes.push('Das Startvermögen am '+calendarDateLabel(start)+' betrug '+money(Number(opening))+'. '+
     'Zuflüsse ('+money(Number(exactDecimal(incoming)))+') minus Abflüsse ('+money(Number(exactDecimal(outgoing)))+') ergeben die Nettozuflüsse ('+signed(gain.net,money)+'). '+
     'Die übrige Wertänderung ist das Anlageergebnis ('+right+'). Das Endvermögen am '+calendarDateLabel(end)+' betrug '+money(Number(closing))+'.');
   }
   if(relative&&!gain.raw&&gain.rate!==null&&gain.startDate!==first.date)notes.push('Renditeberechnung ab '+calendarDateLabel(gain.startDate)+'.');
   if(relative&&!gain.raw&&gain.rate!==null)notes.push(gain.estimated?'Näherung nach Modified Dietz, je Teilperiode verkettet.':'Zeitgewichtete Rendite für den Zeitraum.');
   if(!gain.raw)net='Nach Geldflüssen';
   if(gain.raw)net=changeLabel;
   if(gain.net!==null){
    const amount=money(Math.abs(gain.net));
    net=(gain.net>0?'+':gain.net<0?'−':'')+amount+' '+(gain.net<0?'Nettoabfluss':'Nettozufluss');
   }
  }
 }
 if(hasPeriod&&!gain.raw&&(relative?gain.rate:gain.gain)===null)notes.unshift(gain.reason);
 if(gain.raw&&gain.rate===null)notes.push('Eine prozentuale Wertänderung benötigt einen positiven Startwert.');
 if(gain.incomingEstimated){
  notes.push('Externe Ledger-Zugänge enthalten geschätzte Eingangswerte. Kein Kauf- oder Steuernachweis.');
  net=(net?net+' · ':'')+'~ Eingangswerte geschätzt';
 }
 const sameScope=basis!=='partial'||new Set(usable.map(sample=>(sample.components||[]).map(c=>c.positionId).sort().join('|'))).size<=1;
 if(!sameScope)notes.push('Die bewerteten Positionen wechseln im Zeitraum. Eine gemeinsame Vermögensspanne ist nicht vergleichbar.');
 if(usable.length&&usable.length!==data.length)notes.push('Tage ohne vollständige Bewertung bleiben offen.');
 const info=$('historyCardInfoBody');
 info.textContent=notes.filter(Boolean).join(' ');
 $('historyInfoToggle').hidden=!info.textContent;
 if(!info.textContent)closeModal($('historyCardInfo'));
 $('historyExpandPeriod').hidden=Boolean(last)||range==='all'||!samples.length;
 $('historyValueLabel').textContent=leftLabel;
 $('historyValueAmount').textContent=left;
 $('historySecondary').hidden=!rightLabel;
 $('historyGainLabel').textContent=rightLabel;
 $('historyValueChange').textContent=right;
 const change=relative?gain.rate:(gain.change??gain.gain);
 $('historyValueChange').dataset.direction=change>0?'up':change<0?'down':'flat';
 $('historyNetFlow').textContent=net;
 renderHistoryRange(sameScope?usable:[],basis);
 for(const button of historyMetric.querySelectorAll('[data-history-unit]'))button.setAttribute('aria-pressed',String(button.dataset.historyUnit===historyUnit));
 return gain;
}
function renderRiskAndBridge(gain,hasData,incomplete){
 const bridge=gain.bridge;
 $('performanceBridge').textContent=bridge?'Vom '+calendarDateLabel(bridge.start)+' bis '+calendarDateLabel(bridge.end)+
  ': Anfangsvermögen '+money(Number(bridge.opening))+' + Netto-Außenflüsse ('+money(Number(bridge.net))+
  ') + Ergebnis ('+money(Number(bridge.result))+') = Endvermögen '+money(Number(bridge.closing))+'.':'';
 const disclosure=$('riskDisclosure'),body=$('riskAnalysis');
 disclosure.hidden=!hasData;
 if(disclosure.hidden||!disclosure.open){body.replaceChildren();return;}
 const risk=drawdownHistory(gain);
 if(!risk){
  body.textContent='Kein Renditedrawdown verfügbar. '+(gain.reason||'Es fehlen vergleichbare, geldflussbereinigte Bewertungen.');
  return;
 }
 const current='Am '+calendarDateLabel(risk.lastDate)+': '+share(risk.current*100);
 const summary=risk.worst?'Größter beobachteter Rückgang: '+share(100*risk.worst.drop)+' vom Hoch am '+calendarDateLabel(risk.worst.peak)+' bis zum Tief am '+calendarDateLabel(risk.worst.trough)+'.':'Kein Rückgang an den belegten Tagen.';
 const duration=[];
 if(risk.worst)duration.push(risk.recovered?'Hoch wieder erreicht am '+calendarDateLabel(risk.recovered)+(risk.recoveryDays!==null?' ('+risk.recoveryDays+' Tage seit dem Hoch)':'')+'.':'Bis zum letzten belegten Tag ohne beobachtete Erholung.');
 if(risk.current<0&&risk.underwaterDays!==null)duration.push('Am letzten Stichtag seit '+risk.underwaterDays+' Tagen unter dem Hoch.');
 const chart=drawInteractiveChart(risk.points,{money:share,esc,dateLabel,axisDateLabel:calendarDateLabel,axisFormat:share,
  disjoint:risk.gaps,edgeDates:true,preserveDates:new Set([risk.worst?.peak,risk.worst?.trough,risk.recovered]),
  chartLabel:'Renditerückgang vom bisherigen Höchststand. Pfeiltasten zeigen datierte Prozentwerte.'});
 body.innerHTML='<p><strong>'+esc(current)+'</strong></p><p>'+esc([summary,...duration].join(' '))+'</p>'+chart+
  '<p class="small-help">'+(gain.estimated?'Geldflussbereinigte Näherung nach Modified Dietz, je Teilperiode verkettet.':'Zeitgewichteter Verlauf ohne Außenfluss zwischen den verglichenen Bewertungen.')+
  (risk.gaps||incomplete?' Bewertungslücken: Rückgänge und Erholungen zwischen belegten Tagen sind unbekannt.':'')+'</p>';
 attachChartInteractions(body);
}
function selectedHistoryPeriod(samples){
 if(range!=='calendar')return filterChartPeriod(samples,'wealth',range);
 if(calendarSelection.length!==2)return samples;
 const [from,to]=calendarSelection;
 return samples.filter(s=>s.date>=from&&s.date<=to);
}
let benchmarkSelection=null,benchmarkWriting=false;
const benchmarkNumber=new Intl.NumberFormat('de-AT',{maximumFractionDigits:2});
const signedBenchmarkNumber=new Intl.NumberFormat('de-AT',{maximumFractionDigits:2,signDisplay:'exceptZero'});
function historyPeriodLabel(){
 if(range==='calendar')return calendarSelection.map(calendarDateLabel).join(' – ');
 return CHART_PERIODS.wealth.find(period=>period.value===range).label;
}
function renderLocalBenchmark(days){
 if(page!=='history'||$('localBenchmark').classList.contains('section-obscured'))return;
 syncChartPeriodButtons($('benchmarkPeriods'),'data-benchmark-range',range);
 const series=model.localBenchmarks??[], select=$('localBenchmarkSelect');
 const priceLabel=reference=>benchmarkPriceTypes[reference.priceType]+' laut CSV';
 const entries=series.map(reference=>[localBenchmarkId(reference),reference.name+' · '+reference.symbol+' / '+reference.mic+' / '+reference.currency+' · '+priceLabel(reference)]);
 const options=[['','Referenz auswählen'],...entries];
 if(options.length!==select.options.length||options.some(([value,label],i)=>select.options[i].value!==value||select.options[i].text!==label))
  select.replaceChildren(...options.map(([value,label])=>new Option(label,value)));
 const selected=selectedLocalBenchmark(series,benchmarkSelection);
 select.value=selected?localBenchmarkId(selected):'';
 $('localBenchmarkRemove').hidden=!selected;
 const title=$('localBenchmarkIdentity'),result=$('localBenchmarkResult'),chart=$('localBenchmarkChart');
 title.hidden=!selected;
 title.textContent=selected?[
  selected.name,selected.symbol,selected.isin,selected.mic,'Handelswährung '+selected.currency,
  selected.isin===vwceReference.isin?'Fondsbasiswährung '+vwceReference.fundBaseCurrency:'',
  priceLabel(selected),
  'Dateizeitraum '+calendarDateLabel(selected.points[0].date)+' bis '+calendarDateLabel(selected.points.at(-1).date)
 ].filter(Boolean).join(' · '):'';
 const compared=selected?localBenchmarkComparison(model,days,selected):null;
 chart.hidden=!compared?.portfolio.length;
 $('benchmarkPeriodLabel').textContent='Gewählt: '+historyPeriodLabel()+
  (chart.hidden?'':' · Start mit dem ersten gemeinsam belegten Schlusskurs');
 chart.innerHTML=chart.hidden?'':drawInteractiveChart(compared.portfolio,{
  money:value=>benchmarkNumber.format(value),esc,dateLabel,axisDateLabel:calendarDateLabel,
  axisFormat:value=>benchmarkNumber.format(value),comparison:compared.reference,comparisonLabel:selected.name,
  comparisonNote:'Durchgezogen: Portfolio. Gestrichelt: '+selected.name+'.',
  chartLabel:'Renditevergleich in EUR. Pfeiltasten zeigen datierte Indexwerte für Portfolio und Referenz.',edgeDates:true
 });
 const coverageLinks=$('benchmarkCoverageLinks');
 const gap=compared?.reason||'';
 const portfolioGap=/Portfoliobewertung|Portfoliowert|Schlusskurs|Bestand|Geldflussgrenz|Kapitalbasis|Wechselkursbeleg für/i.test(gap);
 const flowGap=/Geldflussgrenz/i.test(gap);
 coverageLinks.hidden=!portfolioGap&&!flowGap;
 coverageLinks.children[0].hidden=!portfolioGap;
 coverageLinks.children[1].hidden=!flowGap;
 if(!compared){result.textContent=series.length?'Wähle eine lokale Referenz.':'Importiere eine lokale Referenz-CSV.';return;}
 const end=compared.portfolio.at(-1),referenceEnd=compared.reference.at(-1);
 const period=compared.period;
 result.textContent=[
  end?'EUR-Index ab '+calendarDateLabel(compared.portfolio[0].date)+' (Basis 100) bis '+calendarDateLabel(end.date)+
   ' · Portfolio '+benchmarkNumber.format(end.total)+' · Referenz '+benchmarkNumber.format(referenceEnd.total)+'.':'',
  period?'Gemeinsam belegt vom '+calendarDateLabel(period.start)+' bis '+calendarDateLabel(period.end)+'.':'',
  compared.spread===null?'':'Portfolio minus Referenz '+signedBenchmarkNumber.format(compared.spread)+' Prozentpunkte.',
  compared.reason?'Für den gewählten Zeitraum fehlt eine vollständige Vergleichsbasis. '+compared.reason:'',
  selected.priceType==='priceReturn'?'Diese Price-Return-Reihe enthält keine reinvestierten Erträge. Ein Renditeabstand ist dafür nicht verfügbar.':''
 ].filter(Boolean).join(' ');
 if(end)attachChartInteractions(chart);
}

// A selected calendar date includes that whole day. Its opening is the
// preceding close, if documented. Never borrow a more distant earlier value.
function historyCut(samples,selected=range){
 const days=selected==='calendar'?null:chartPeriodDays('wealth',selected);
 const from=selected==='calendar'?calendarSelection[0]:days?new Date(Date.now()-(days-1)*864e5).toISOString().slice(0,10):null;
 const to=selected==='calendar'?calendarSelection[1]:days?new Date().toISOString().slice(0,10):null;
 const previous=from?new Date(Date.parse(from)-864e5).toISOString().slice(0,10):null;
 const data=historyCardSamples(samples.filter(s=>(!previous||s.date>=previous)&&(!to||s.date<=to)));
 return {data,previous,to};
}
const returnFormat=new Intl.NumberFormat('de-AT',{style:'percent',minimumFractionDigits:2,maximumFractionDigits:2});
function renderPeriodReturns(period,previous,to,gain){
 const start=period[0]?.date,end=period.at(-1)?.date;
 const valid=period.length>=2;
 const days=valid?(Date.parse(end)-Date.parse(start))/864e5:0;
 const short=days<90;
 const rate=valid?portfolioXirr(model,start,end,period):null;
 const twr=valid?portfolioTwr(model,start,end,period):null;
 const dietz=twr==null&&!gain.raw&&gain.estimated?gain.rate:null;
 const percent=v=>returnFormat.format(v);
 const applied=valid?'Ausgewertete Schlusswerte: '+calendarDateLabel(start)+' – '+calendarDateLabel(end)+'.':'Zwei belegte Schlusswerte fehlen.';
 $('performancePeriod').textContent='Gewählter Zeitraum: '+historyPeriodLabel()+' · '+applied+(period[0]?.scopeLabel?' '+period[0].scopeLabel+'.':'')+
  (valid&&previous?(previous===start?' Der Vortagsschluss schließt den ersten Tag vollständig ein.':' Der Vortagsschluss fehlt. Die Auswertung beginnt später.'):'')+
  (valid&&to&&end<to?' Der letzte belegte Schlusswert liegt vor dem gewählten Ende.':'');
 const annual=rate==null||short?null:'IZF '+percent(rate)+' pro Jahr';
 const result=twr!=null?'TTWROR '+percent(twr):dietz!=null?'Modified Dietz ≈ '+percent(dietz):null;
 $('performanceSummary').textContent=[period[0]?.scopeLabel?'Teilbestand':'',annual,result].filter(Boolean).join(' · ');
 const periodRate=rate==null||!short?null:Math.expm1(Math.log1p(rate)*days/365);
 const moneyWeighted=rate==null?'offen':short?percent(periodRate)+' im Zeitraum':percent(rate)+' pro Jahr';
 const issue=valid?gain.reason:'Start- oder Endbewertung fehlt.';
 $('performanceInfo').innerHTML='<dl class="performance-metrics"><div><dt title="Interner Zinsfuß">IZF · ACT/365</dt><dd>'+
  esc(moneyWeighted)+'</dd></div><div><dt title="Zeitgewichtete Rendite">TTWROR</dt><dd>'+
  (twr==null?'offen':esc(percent(twr)))+'</dd></div></dl>'+
  (dietz==null?'':'<p>Periodenrendite nach Modified Dietz: ≈ '+esc(percent(dietz))+' (verkettete Teilperioden).</p>')+
  (rate==null||twr==null?'<p>'+esc(issue||(twr==null?'Für die zeitgewichtete Rendite fehlt eine Bewertung an einer Geldflussgrenze oder eine positive Kapitalbasis.':'Für den Zeitraum ist kein eindeutiger IZF berechenbar.'))+'</p>':'');
}

function coveragePricePosition(days,model,positions){
 let id;
 // Only a missing close on a known, nonzero holding with a known FX rate is unambiguous.
 for(const day of days)for(const {positionId,valuation} of day.missing){
  if(!positionId||(id&&id!==positionId)||valuation?.priceType!=='close'||valuation.priceExact!==null||
     !valuation.fxExact||!valuation.quantityExact||valuation.quantityExact==='0')return null;
  id=positionId;
 }
 if(!id||model.csvSessionHistories?.[id])return null;
 return positions.find(p=>p.id===id);
}
function coveragePendingWallet(missing){
 const id=missing[0]?.positionId;
 if(!id||!missing.every(item=>item.positionId===id&&item.valuation?.quantitySource==='blockchain-UTC-EOD'&&
    item.valuation.quantityExact===null))return null;
 return walletHistoryUI.pendingPosition(id);
}
function renderHistory(){
 const model=valuationView();
 refreshPortfolioProjection();
 let wealth=wealthView();
 if(modelHistoryKey!==wealthKey){modelHistoryCached=modeledWealthSeries(model);modelHistoryKey=wealthKey;}
 const modelAvailable=modelHistoryCached.samples.length>0;
 if(modelHistorySelected&&!modelAvailable)modelHistorySelected=false;
 const samples=modelHistorySelected?modelHistoryCached.samples:wealth.samples;
 const observations=!modelHistorySelected&&wealthBasis==='auto'&&wealth.basis!=='partial'?historyObservations(model):[];
 const disclosure=$('historyCalendarDisclosure');disclosure.hidden=!samples.length&&!observations.length;if(disclosure.hidden)historyCalendarDialog.close({restoreFocus:false});

 const personal=!modelHistorySelected&&wealth.basis==='reconstructed';
 const {data,previous,to}=personal?historyCut(samples):{data:historyCardSamples(selectedHistoryPeriod(samples))};
 const days=selectedHistoryPeriod(wealth.projection.days);
 renderLocalBenchmark(days);
 const period=personal?data:[];
 const gain=renderHistoryCard(model,samples,data,modelHistorySelected?'model':wealth.basis);
 renderPeriodReturns(period,previous,to,gain);
 $('performanceCashflows').hidden=!model.bookings.length;
 $('historySourceStatus').textContent=modelHistorySelected?'Modellverlauf · heutige Stückzahlen angenommen · keine persönliche Rendite':
  (samples.length?wealth.label:'Beobachtete Gesamtstände')+(days.some(day=>day.totalEURExact===null)?' · Bewertungslücken':'');
 const modelNote=$('historyModelNote');
 modelNote.hidden=!modelHistorySelected;
 modelNote.textContent=modelHistorySelected?['Heutige Guthaben zum Nominalbetrag ohne Zinsentwicklung.',modelHistoryCached.reason].filter(Boolean).join(' '):'';
 if(page==='history')$('pageDescription').textContent=PAGE_DESCRIPTIONS.history;
 const emptyHistory=!samples.length&&!observations.length;
 $('historyCoverage').hidden=!model.positions.length;
 $('historySourceStatus').hidden=emptyHistory;
 $('chartPeriods').classList.toggle('hidden',emptyHistory&&!modelAvailable);
 $('historyChart').classList.toggle('is-empty',emptyHistory);
 const basis=$('historyBasis');
 basis.querySelector('[value="partial"]').disabled=!wealth.projection.days.some(d=>d.partialEURExact!==null);
 basis.querySelector('[value="model"]').disabled=!modelAvailable;
 basis.value=modelHistorySelected?'model':basis.querySelector(`[value="${wealthBasis}"]`).disabled?'auto':wealthBasis;
 const modelAvailability=$('historyModelAvailability');
 modelAvailability.hidden=modelAvailable;
 modelAvailability.textContent=modelAvailable?'':'Modellverlauf derzeit nicht verfügbar. '+modelHistoryCached.reason;
 const missing=wealth.projection.days.flatMap(day=>day.missing);
 const missingCourses=missing.some(item=>/kurs|wechselkurs|bewertung fehlt/i.test(item.reason));
 const missingHoldings=missing.some(item=>!/kurs|wechselkurs|bewertung fehlt/i.test(item.reason));
 const priceHint=model.positions.length>0&&(missingCourses||!samples.length);
 const csvPositions=priceHint?priceCSVPositions():[];
 const pricePosition=csvPositions.length&&!modelHistorySelected&&coveragePricePosition(days,model,csvPositions);
 const pendingWallet=!modelHistorySelected&&model.walletHistory?.pending.length&&days.some(day=>day.missing.length)&&coveragePendingWallet(missing);
 const hintCount=Number(priceHint)+Number(missingHoldings);
 $('coverageHintCount').textContent=' · '+countLabel(hintCount,'Hinweis','Hinweise');
 $('coverageEvidence').innerHTML=
  (pricePosition?'<p>Im gewählten Zeitraum fehlen Schlusskurse. An diesen Tagen lässt sich der Gesamtwert nicht vollständig berechnen.</p>'+
   '<a class="history-action-link" data-history-prices data-coverage-position="'+esc(pricePosition.id)+'" href="?page=more#marketSettings">Kurs-CSV für „'+esc(pricePosition.name)+'“ prüfen →</a>':
   csvPositions.length?'<p>Für manche Tage fehlen Kurse oder Wechselkurse.</p><a class="history-action-link" data-history-prices href="?page=more#marketSettings">Fehlende Kurse ergänzen →</a>':
   priceHint?'<p>Für manche Tage fehlen Kurse oder Wechselkurse. Für den Kurs-CSV-Import ist keine Wertpapierposition verfügbar.</p>':'')+
  (pendingWallet?'<p>Der Abruf der Wallet-Historie ist noch offen. Im gewählten Zeitraum fehlt der Bestandsnachweis.</p>'+
   '<button type="button" class="link-button history-action-link" data-action="wallet-history" data-id="'+esc(pendingWallet.id)+'" aria-haspopup="dialog">Wallet-Historie prüfen →</button>':
   missingHoldings?'<p>Für manche Tage fehlen Bestände oder Kontobelege.</p><a class="history-action-link" href="?page=positions" data-history-holdings>Bestände prüfen →</a>':'')+
  (samples.length&&wealth.basis==='reconstructed'&&!missing.length?'<p>Die angezeigten Werte sind durch Bestände und Kurse belegt.</p>':'');
 const closing=days.at(-1);
 if(!modelHistorySelected&&closing&&Object.hasOwn(closing,'capitalEURExact')){
  const amount=v=>v===null?'offen':money(Number(v));
  const detail=document.createElement('p');
  detail.dataset.dailyJournal='';
  detail.textContent='Journal bis '+calendarDateLabel(closing.date)+' · Gebuchte Nettozuflüsse seit Beginn '+
   amount(closing.capitalEURExact)+' · FIFO-Einstand der Anlagen '+amount(closing.investmentCostEURExact)+
   ' · Buchgewinn '+amount(closing.bookGainEURExact);
  $('coverageEvidence').append(detail);
 }
 renderRiskAndBridge(gain,Boolean(model.positions.length),days.some(d=>d.totalEURExact===null));
 const relative=historyUnit==='percent';
 const curve=balanceChartView(wealth,model,showSettlements,wealthBasis);
 const scoped=curve!==wealth&&!relative&&!modelHistorySelected;
 const scope=$('chartScope');
 scope.hidden=curve===wealth;
 scope.textContent=scope.hidden?'':scoped?'Bestandskurve ohne CSV-Verrechnungskonten · Kennzahlen und Kapitalreferenz für das gesamte Journal.':'Rendite und Modellverlauf verwenden auch CSV-Verrechnungskonten.';
 const estimateKey=wealthKey+':'+showSettlements;
 const estimateOption=$('historyEstimates'),eligibleForEstimates=!modelHistorySelected&&wealthBasis==='auto';
 if(eligibleForEstimates&&historyEstimateKey!==estimateKey){historyEstimateCache=historyDisplayEstimates(curve,model);historyEstimateKey=estimateKey;}
 estimateOption.closest('label').hidden=!eligibleForEstimates||!historyEstimateCache.length;
 // Isolated observations and interpolated unit prices belong only to the
 // EUR chart. The cut, gain, drawdown and capital steps above use measured data.
 const chartData=scoped?(personal?historyCut(curve.samples).data:historyCardSamples(selectedHistoryPeriod(curve.samples))):observations.length?historyCardSamples([...data,...historyCut(observations).data]):data;
 const estimates=eligibleForEstimates&&estimateOption.checked&&!relative&&chartData.length?
  historyEstimateCache.filter(e=>e.date>=chartData[0].date&&e.date<=chartData.at(-1).date):[];
 const estimateNote=$('historyEstimateNote'),legend=$('historyEstimateLegend');
 legend.hidden=estimateNote.hidden=!estimates.length;
 legend.classList.toggle('points',historyChartStyle==='points');
 estimateNote.textContent=estimates.length?(historyChartStyle==='points'?'Hohle Punkte':'Gestrichelte Abschnitte')+
  ' zeigen geschätzte Stückpreise für bis zu sieben fehlende Kalendertage. Renditen und Rückgänge verwenden nur belegte Bewertungen.':'';
 const reference=!modelHistorySelected&&wealth.basis==='reconstructed'?capitalReferenceSeries(model,period):null,comparisonToggle=$('compareCapital');
 comparisonToggle.disabled=!reference||relative;
 if(!reference&&!modelHistorySelected)comparisonToggle.checked=false;
 comparisonToggle.closest('label').hidden=!reference||relative;
 $('coverageCapital').hidden=Boolean(reference)||modelHistorySelected;
 $('coverageCapitalNote').hidden=Boolean(model.externalCashFlows?.length);
 const firstRun=!model.positions.length&&!hasJournalBookings();
 const historyStart='<article class="portfolio-start-card" aria-labelledby="historyStartTitle"><h2 id="historyStartTitle" tabindex="-1">Mit dem Verlauf starten</h2><p>Erfasse Buchungen, um die Entwicklung deines Vermögens zu verfolgen.</p><a class="btn primary" href="?page=bookings" data-go="bookings">Zu den Buchungen</a><ul>'+
  '<li>'+svg('history',18)+'<div><strong>Tagesverlauf</strong><span>Sieh, wie sich dein Vermögen anhand historischer Kurse und Buchungen entwickelt hat.</span></div></li>'+
  '<li>'+svg('chart-no-axes-combined',18)+'<div><strong>Rendite</strong><span>Sieh die geldgewichtete und die zeitgewichtete Rendite für den gewählten Zeitraum.</span></div></li>'+
  '<li>'+svg('more',18)+'<div><strong>Simulation</strong><span>Spiele durch, wie sich Sparraten, Entnahmen und Renditeannahmen auf dein Vermögen auswirken könnten.</span></div></li>'+
  '<li>'+svg('chart-no-axes-combined',18)+'<div><strong>Benchmark</strong><span>Vergleiche deine zeitgewichtete Portfoliorendite mit einer lokal importierten Referenz.</span></div></li></ul>'+
  '</article>';
 const historyIncomplete='<div class="history-empty-content"><p>Für den Verlauf fehlen historische Kurse oder Bestände.</p><button type="button" class="btn outline" data-action="history-positions">Positionen und Historie prüfen</button>'+(modelAvailable?'<button type="button" class="btn outline" data-history-show-model>Heutigen Bestand als Modellverlauf anzeigen</button>':'')+'</div>';
 const focusStart=firstRun&&location.hash==='#localBenchmark'&&
  (document.activeElement===document.body||document.activeElement===$('historyStartTitle'));
 $('historyChart').innerHTML=firstRun?historyStart:(scoped?!chartData.length:emptyHistory)?historyIncomplete:relative?drawRelativeHistory(gain,historyChartStyle,wealth.basis==='observed'&&!modelHistorySelected):drawChart(chartData,comparisonToggle.checked?reference:null,historyChartStyle,estimates,wealth.basis==='observed'&&!modelHistorySelected,true);
 comparisonToggle.closest('.history-capital-comparison').hidden=!$('historyChart').querySelector('.chart-plot')||relative||!reference;
 if(focusStart)$('historyStartTitle').focus({preventScroll:true});
 attachChartInteractions($('historyChart'));syncChartPeriodButtons($('chartPeriods'),'data-range',range,period=>period==='all'||(personal?historyCut(samples,period).data:filterChartPeriod(samples,'wealth',period)).length>=2);renderHistoryCalendar();}
let concentration=null,instrumentLimit=50;
function renderConcentration(){
 const target=$('instrumentAllocationBody');
 if(!$('instrumentAllocation').open){target.replaceChildren();concentration=null;return;}
 concentration=instrumentAllocation(currentHoldings().positions);
 target.innerHTML=instrumentAllocationMarkup(concentration,{esc,money,limit:instrumentLimit});
}
function renderPositions(){
 const model=currentHoldings();
 const emptyPositions=!model.positions.length,addAsset=$('addWizard');
 $('instrumentAllocation').hidden=emptyPositions||qualityReviewOpen||!instrumentAllocation(model.positions).rows.length;
 $('allocationPlan').hidden=emptyPositions;
 allocationPlanUI.render();
 if($('instrumentAllocation').open)renderConcentration();
 positionActionsHome.hidden=emptyPositions;
 addAsset.classList.toggle('responsive-action',!emptyPositions);
 if(!emptyPositions&&addAsset.parentElement!==positionActions)positionActions.prepend(addAsset);
 renderMarketSupply();
 $('positionArchiveFilter').value=positionArchiveView;
 $('positionArchiveHint').textContent=model.positions.some(p=>p.archived)?'Archivierte Positionen behalten weiterhin ihre bisherigen Bewertungsregeln in Vermögen, Konten und Verlauf.':'';
 const review=structuredQualityReview(model),quality=review.quoteSummary,q=quality.counts,uncertain=quality.total-q.confirmed;
 $('quoteQualitySummary').textContent=quality.total?'Kurse: '+q.confirmed+' bestätigt · '+uncertain+' nicht bestätigt':'Kurse: Noch keine Bewertungen';
 const breakdown=[q.stale&&q.stale+' älter als 7 Tage',q.derived&&q.derived+' aus Bewertungsdaten',q.missing&&q.missing+' ohne Kurs',q.review&&q.review+' mit Prüfhinweis',q.undated&&q.undated+' ohne Kursdatum',q.unverified&&q.unverified+' ohne bestätigte Quelle'].filter(Boolean);
 $('quoteQualityBreakdown').textContent=breakdown.length?breakdown.join(' · '):quality.total?'Alle berücksichtigten Kurse sind aktuell bestätigt.':'Hier werden später Kursquellen und Einschränkungen erklärt.';
 const unresolved=unresolvedListings(),allReview=review.groups,reviewItems=filterQualityReview(allReview,{kind:reviewKind,accountId:reviewAccount});
 const reviewById=new Map(allReview.map(g=>[g.id,g]));
 $('legacyQuoteAudit').hidden=legacyQuoteDiscrepancies(model).length===0&&!legacyAuditPerformed;
 const tools=$('qualityReviewTools');tools.classList.toggle('hidden',!qualityReviewOpen);
 $('qualityReviewKind').value=reviewKind;
 $('qualityReviewAccount').innerHTML='<option value="">Alle Konten</option>'+model.accounts.map(a=>'<option value="'+esc(a.id)+'"'+(reviewAccount===a.id?' selected':'')+'>'+esc(a.name+' · '+(model.providers.find(p=>p.id===a.providerId)?.name||'Anbieter unbekannt'))+'</option>').join('');
 $('qualityReviewCount').textContent=reviewItems.length+' von '+allReview.length+' betroffenen Positionen. Mehrere Hinweise zählen dieselbe Position nur einmal. Archivierte Positionen sind eingeschlossen.';
 renderQualityReview(review,reviewItems);
 const reviewAction=$('listingReviewAction'),reviewPanel=$('listingReviewPanel'),reviewButton=$('resolveListings');
 if(!unresolved.length)listingReviewOpen=false;
 reviewAction.classList.toggle('hidden',unresolved.length===0);
 const relevant=unresolved.filter(p=>listingReviewGaps(p).relevant.length),optionalOnly=unresolved.length-relevant.length;
 $('listingReviewIntro').textContent=unresolved.length+
  ' Wertpapierposition'+(unresolved.length===1?'':'en')+' mit fehlenden Angaben. '+
  (relevant.length?relevant.length+' mit möglicherweise kursrelevanten Kennungen. ':'')+
  (optionalOnly?optionalOnly+' nur ohne ISIN (optional). ':'')+
  'Das sind nicht automatisch Fehler.';
 reviewButton.textContent=listingReviewOpen?'Übersicht schließen':'Positionen ansehen ('+unresolved.length+')';
 reviewButton.setAttribute('aria-expanded',String(listingReviewOpen));
 reviewPanel.classList.toggle('hidden',!listingReviewOpen||!unresolved.length);
 if(listingReviewOpen&&unresolved.length){
  const ordered=unresolved.slice().sort((a,b)=>Number(Boolean(listingReviewGaps(b).relevant.length))-Number(Boolean(listingReviewGaps(a).relevant.length))||a.name.localeCompare(b.name,'de'));
  const items=ordered.slice(0,listingReviewLimit).map(p=>{
   const gaps=listingReviewGaps(p);
   const provider=model.providers.find(x=>x.id===p.providerId),account=model.accounts.find(x=>x.id===p.accountId);
   return '<div class="listing-review-item"><div class="listing-review-main"><strong>'+esc(p.name)+'</strong>'+
    '<small>'+esc([provider?.name,account?.name].filter(Boolean).join(' · '))+'</small>'+
    (gaps.relevant.length?'<span class="listing-review-relevant">Für die Kurszuordnung prüfen: '+esc(gaps.relevant.join(', '))+'</span>':'')+
    (gaps.optional.length?'<span class="listing-review-optional">Optional: '+esc(gaps.optional.join(', '))+'</span>':'')+
    '</div><button class="btn outline" type="button" data-action="edit-position" data-id="'+esc(p.id)+
    '" aria-label="'+esc(p.name)+' bearbeiten">Bearbeiten</button></div>';
  });
  reviewPanel.innerHTML='<h3 id="listingReviewHeading" tabindex="-1">Betroffene Wertpapierpositionen ('+unresolved.length+')</h3>'+
   '<p class="small-help">Fehlende Kennungen können die automatische Kurszuordnung erschweren; sie bedeuten nicht zwangsläufig falsche Bestände oder Kurse. Eine ISIN ist optional. Die Kursqualität wird separat angezeigt.</p>'+
   '<div class="listing-review-items">'+items.join('')+'</div>'+
   (ordered.length>listingReviewLimit?'<button type="button" class="btn outline listing-review-more" data-action="more-listing-review">Weitere '+
    Math.min(50,ordered.length-listingReviewLimit)+' Positionen anzeigen</button>':'');
 }else reviewPanel.replaceChildren();
 const providers=model.providers.map(p=>[p.id,p.name]);const accountFilter=filter.startsWith('account:')?model.accounts.find(a=>a.id===filter.slice(8)):null;
 $('positionFilters').innerHTML=[['all','Alle'],...(accountFilter?[[filter,'Konto: '+accountFilter.name]]:[]),...providers]
  .map(([id,label])=>'<button class="filter '+(filter===id?'active':'')+'" data-filter="'+esc(id)+'" aria-pressed="'+(filter===id)+'">'+esc(label)+'</button>').join('');
 const closed=closedCSVPositions(valuationView());
 for(const p of model.positions)if(p.observation&&p.quantityExact!=='0')closed.delete(p.id);
 const small=positionArchiveView==='active'?model.positions.filter(p=>!p.archived&&belowActiveMinimum(p)).length:0;
 if(small)$('positionArchiveHint').textContent+=' Kleine Bestände unter 1,00 € bei Wertpapieren und Krypto oder unter 0,01 € bei Guthaben siehst du in „Alle Positionen“. Summen und Verlauf enthalten sie weiterhin.';
 const scoped=positionListScope(model.positions,{view:positionArchiveView})
  .filter(p=>(positionArchiveView!=='active'||!closed.has(p.id))&&
   (filter==='all'||(accountFilter?p.accountId===accountFilter.id:p.providerId===filter)));
 if(positionKind&&!scoped.some(p=>p.kind===positionKind))positionKind='';
 const filtered=positionKind?scoped.filter(p=>p.kind===positionKind):scoped;
 const matching=searchAndSortPositions(filtered,model,$('positionSearch').value,$('positionSort').value,valueEUR);
 const visible=filterSmallPositionValues(matching,positionValueFilterExact);
 const pagePositions=visible.slice(0,positionLimit);
 const linkedPosition=page==='positions'&&model.positions.find(p=>p.id===linkedDetailId('position'));
 renderedPositionDetail=linkedPosition?.id??'';
 if(linkedPosition&&!pagePositions.includes(linkedPosition))pagePositions.unshift(linkedPosition);
 if(page==='positions')renderPositionHead(scoped,allReview,model);
 const activeFilters=[$('positionSearch').value.trim(),$('positionSort').value!=='kind',positionArchiveView!=='active',positionValueFilterRaw].filter(Boolean).length;
 $('positionFilterCount').textContent=activeFilters?' · '+activeFilters:'';
 $('positionValueFilter').value=positionValueFilterRaw;
 $('positionValueFilter').setAttribute('aria-invalid',String(Boolean(positionValueFilterError)));
 $('positionValueFilterHint').textContent=(positionValueFilterError?positionValueFilterError+' ':'')+(matching.length-visible.length)+' von '+matching.length+' Treffern ausgeblendet. Nur Anzeige; Summen unverändert. Nicht bewertete Positionen und Verbindlichkeiten bleiben sichtbar.';
 positionMatchingIds=visible.map(p=>p.id);renderPositionSelection();
 const undated=new Set(model.journalEntries.filter(entry=>entry.type==='legacy-opening'&&entry.date===null)
  .map(entry=>entry.postings[0].positionId));
 const positionsById=new Map(model.positions.map(p=>[p.id,p]));
 const representedPositions=new Map();
 for(const position of model.positions){
  const representativeId=position.representedByPositionId;
  if(!representativeId)continue;
  if(!representedPositions.has(representativeId))representedPositions.set(representativeId,[]);
  representedPositions.get(representativeId).push(position);
 }
 const expandedRows=new Set([...$('positionList').querySelectorAll('.holding-expand[open]')].map(el=>el.closest('.position-entry').dataset.positionId));
 const list=pagePositions.map(p=>{
  const provider=model.providers.find(x=>x.id===p.providerId),account=model.accounts.find(a=>a.id===p.accountId),stale=oldProviderQuote(p),quality=priceQuality(p);
  const quoteDate=quoteDateLabel(p.quoteAsOf);
  const source=p.quoteSource||((p.priceStatus&&isDerivedQuoteText(p.priceStatus))?'Zuletzt gespeicherter Wert':'');
  // Quote date takes precedence: do not print an unrelated position-edit timestamp beside it.
  const accountType={securities:'Depot',wallet:'Wallet',exchange:'Kryptobörse',savings:account?.cashTerms?.fixedTerm?'Festgeld':'Sparkonto',checking:'Girokonto'}[account?.type]||account?.name;
  const regularClose=quality.state==='confirmed'&&['etf','stock','fund'].includes(p.kind)&&/\bEOD(?:HD)?\b|Schlusskurs/i.test(source);
  const caption=[provider?.name||'Unbekannt',accountType,quoteDate].filter(Boolean).map(esc).join(' · ');
  const tags=(closed.has(p.id)?'<span class="tag neutral">Geschlossen</span>':'')+(p.archived?'<span class="tag neutral">Archiviert · Bewertung unverändert</span>':'')+'<span class="holding-quantity">'+esc(exactQuantityLabel(p.quantityExact??p.quantity)+' '+(p.symbol||(p.kind==='cash'?p.currency:'Stk.')))+'</span>'+
   (p.observation?'<span class="tag '+(p.journalQuantity?'warn':'neutral')+'">Stand '+esc(dateLabel(p.observation.asOf))+
    (p.journalQuantity?' · Historie offen':'')+'</span>':'')+
   (undated.has(p.id)?'<button type="button" class="link-button" data-action="date-legacy-opening" data-id="'+esc(p.id)+'">Datum offen</button>':'')+
   (p.valuationMode==='excluded'?'<span class="tag warn">Nicht doppelt summiert</span>':p.valuationMode==='liability'?'<span class="tag warn">Verbindlichkeit</span>':'')+
   (p.wallet?.enabled?'<span class="tag">Wallet verbunden</span>':p.managementSource==='transactions'?'<span class="tag neutral">Transaktionsbasiert</span>':'')+
   (quality.state==='ignored'||regularClose?'':'<span class="tag '+(quality.state==='confirmed'?'neutral':'warn')+'">'+esc(quality.label)+'</span>');
  const facts=[
   [p.inventoryOpen?'Teilmenge im Journal':p.cashOpenFrom?'Journalteilbetrag':'Bestand',exactQuantityLabel(p.quantityExact??p.quantity)],
   ['Kurs je Einheit',displayQuotePrice(p)===null?'Nicht verfügbar':exactQuantityLabel(p.priceExact??p.price)+' '+p.currency],
   ...(p.currency!=='EUR'?[['EUR je Einheit Kurswährung',p.fxRate===null?'Nicht verfügbar':exactQuantityLabel(p.fxRateExact??p.fxRate)]]:[]),
   ['Wallet-Saldo bei Erfassung',p.balanceObservedAt?new Date(p.balanceObservedAt).toLocaleString('de-AT'):''],
   ['Kursquelle',p.quoteSource||((p.priceStatus&&isDerivedQuoteText(p.priceStatus))?'Gespeicherter Bewertungstag':'Unbekannt')],
   ['Kursstand',quoteDate||'Nicht angegeben'],
   ['Kursqualität',quality.label],
   ...valuationEvidenceLabels(p).map(label=>{const [key,...value]=label.split(': ');return value.length?[key,value.join(': ')]:['Bewertungs-FX',label];}),
   ...(reviewById.get(p.id)?.issues.some(i=>i.category==='quote')?[['Bewertungshinweis',reviewById.get(p.id).issues.filter(i=>i.category==='quote').map(i=>i.label).join(' · ')]]:[]),
   ...(reviewById.get(p.id)?.issues.some(i=>i.category==='history')?[['Historienhinweis',reviewById.get(p.id).issues.filter(i=>i.category==='history').map(i=>i.label).join(' · ')],['Historien-Datenstand',reviewById.get(p.id).issues.filter(i=>i.category==='history'&&i.asOf).map(i=>dateLabel(i.asOf.slice(0,10))).join(' · ')||'Nicht angegeben']]:[]),
   ...(p.updatedAt?[['Position zuletzt geändert',dateLabel(p.updatedAt.slice(0,10))]]:[]),
   ...(p.isin?[['ISIN',p.isin]]:[]),
   ...(p.exchange?[['Börse',p.exchange]]:[]),
   ...(p.mic?[['MIC',p.mic]]:[]),
   ...(p.coinId?[['CoinGecko-ID',p.coinId]]:[]),
   ...(p.wallet?.enabled?[['Netzwerk',p.wallet.chain],['Öffentliche Wallet-Adresse',p.wallet.address]]:[])
  ];
  const representative=positionsById.get(p.representedByPositionId),represented=representedPositions.get(p.id);
  const relationships=(p.representedByPositionId?'<div><dt>Wird repräsentiert durch</dt><dd>'+
   (representative?linkedDetailAnchor('position',representative.id,representative.name):'Verknüpfte Position fehlt')+'</dd></div>':'')+
   (represented?'<div><dt>Repräsentiert</dt>'+represented.map(position=>'<dd>'+linkedDetailAnchor('position',position.id,position.name)+'</dd>').join('')+'</div>':'');
  // Management keeps its original numeric facts. The full detail already
  // supplies amount, price, source and evidence, so don't render those twice.
  const supplemental=facts.filter(([label,value],i)=>value&&!(label==='Bewertungshinweis'&&value===quality.label)&&(positionSelecting||
   i>1&&!['Kursquelle','Kursstand'].includes(label)&&!valuationEvidenceLabels(p).some(v=>v.startsWith(label+': ')||v===value)));
  const rows=relationships+supplemental.map(([label,value])=>'<div><dt>'+esc(label)+'</dt><dd>'+esc(value)+'</dd></div>').join('');
  const h=historyAction(model,p);
  const secondaryActions=linkedBookingsButton('position',p.id)+(p.kind==='cash'?'<button type="button" class="btn outline" data-action="check-cash-balance" data-id="'+esc(p.id)+'" aria-label="Kontostand für '+esc(p.name)+' prüfen">Kontostand prüfen</button>':'')+(h?'<button type="button" class="btn outline" data-action="'+h.action+'" data-id="'+esc(p.id)+'">'+h.label+'</button>':'');
  return '<div class="position-entry" data-asset-kind="'+esc(p.kind)+'" data-position-id="'+esc(p.id)+'"><div class="position-card-tools"></div><div class="holding-row">'+
   '<div class="holding-l">'+(positionSelecting?'<label class="holding-mark selection-check selection-mark"><input type="checkbox" data-position-select="'+esc(p.id)+'" '+(selectedPositionIds.includes(p.id)?'checked ':'')+'aria-label="'+esc(p.name+' · '+(account?.name||'Konto')+' auswählen')+'"><span class="selection-glyph" aria-hidden="true">'+svg(positionIconName(p,account),21)+'</span></label>':'<div class="holding-mark">'+svg(positionIconName(p,account),21)+'</div>')+
   '<div class="holding-info"><div class="holding-name" title="'+esc(p.name)+'">'+esc(p.name)+'</div>'+
   '<div class="holding-note">'+caption+'</div><div>'+tags+'</div>'+
   (csvPrices?.view===model&&csvPrices.missingIds.includes(p.id)&&!positionSelecting?
    '<button class="link-button" type="button" data-action="edit-position" data-id="'+esc(p.id)+'">Kurszuordnung prüfen</button>':'')+
   '</div></div>'+
   '<div class="holding-r"><strong class="holding-money">'+esc(positionValueLabel(p,valueEUR(p),money))+'</strong>'+
   '</div></div>'+
   '<div class="detail-action-row position-detail-actions"><details class="holding-expand"'+(page==='positions'&&!positionSelecting&&expandedRows.has(p.id)?' open':'')+'><summary>Bestand und Kursdetails</summary>'+
   '<dl class="holding-facts">'+rows+'</dl><div class="provider-position-detail" data-position-detail="'+esc(p.id)+'"></div>'+
   '<div class="position-actions" role="group" aria-label="'+esc('Aktionen für '+p.name)+'">'+secondaryActions+'</div></details>'+
   (positionSelecting?'<button type="button" class="link-button detail-edit" data-action="edit-position" data-id="'+esc(p.id)+'" aria-label="'+esc(p.name)+' bearbeiten">Bearbeiten</button>':'')+'</div></div>';
 });
 const grouped=$('positionSort').value==='kind';
 const positionRows=grouped?groupedList(pagePositions,p=>TYPES[p.kind]||'Sonstiges',(_,i)=>list[i]):'<div class="list-frame">'+list.join('')+'</div>';
 if(emptyPositions){
  if($('positionList').contains(addAsset))return;
  $('positionList').innerHTML='<article class="portfolio-start-card" aria-labelledby="positionStartTitle"><h2 id="positionStartTitle">Mit Positionen starten</h2>'+
   '<p>Erfasse deine erste Position, um dein Vermögen im Überblick zu sehen.</p><div class="toolbar-buttons action-group"></div><ul>'+
   '<li>'+svg('asset-etf',18)+'<div><strong>ETFs und Aktien</strong><span>Trage deine Wertpapiere mit Stückzahl und Kurs ein.</span></div></li>'+
   '<li>'+svg('wallet',18)+'<div><strong>Krypto-Wallets</strong><span>Verbinde eine unterstützte Wallet über ihre öffentliche Adresse.</span></div></li>'+
   '<li>'+svg('bank',18)+'<div><strong>Guthaben</strong><span>Erfasse den Kontostand deines Giro-, Tagesgeld- oder Festgeldkontos.</span></div></li></ul>'+
   '</article>';
  $('positionList').querySelector('.toolbar-buttons').append(addAsset);
  return;
 }
 $('positionList').innerHTML=pagePositions.length?positionRows+
  (visible.length>positionLimit?'<div class="empty"><button type="button" class="btn outline" data-action="more-positions">Weitere '+Math.min(100,visible.length-positionLimit)+' Positionen anzeigen</button></div>':''):
  empty(matching.length?'Keine Positionen ab dieser Anzeigegrenze. Leere die Grenze, um alle Treffer zu sehen.':filter==='all'?(positionArchiveView==='archived'?'Keine archivierten Treffer.':positionArchiveView==='all'?'Keine Treffer in dieser Ansicht.':'Keine aktiven Treffer. Bei Bedarf unter „Ansicht“ archivierte Positionen anzeigen.'):
   'Keine Positionen bei diesem Anbieter.');
}
function selectionCoverage(selected,pageIds,scopeIds){
 const set=new Set(selected),complete=scopeIds.length>0&&scopeIds.every(id=>set.has(id)),pageComplete=pageIds.length>0&&pageIds.every(id=>set.has(id));
 return {checked:complete||pageComplete,partial:!complete&&!pageComplete&&selected.length>0,next:complete?'Auswahl zurücksetzen':pageComplete||!pageIds.length?'Alle gefilterten auswählen ('+scopeIds.length+')':'Aktuelle Seite auswählen ('+pageIds.length+')'};
}
function positionSelectionScope(){
 return positionMatchingIds;
}
function selectionMaster(id,coverage,disabled){
 return '<label class="selection-master" title="'+coverage.next+'"><input id="'+id+'" type="checkbox" aria-label="'+coverage.next+'" '+(disabled?'disabled':'')+'><span>'+coverage.next+'</span></label>';
}
function renderPositionSelection(){
 const tools=$('positionSelectionTools'),status=$('positionSelectionStatus'),head=$('positionListHead');
 if(!model.positions.length){positionSelecting=false;selectedPositionIds=[];head.replaceChildren();tools.innerHTML='';status.textContent='';return;}
 head.innerHTML='<button type="button" class="btn light" data-action="'+(positionSelecting?'cancel-selection':'select-positions')+'" aria-controls="positionSelectionTools positionList" aria-pressed="'+positionSelecting+'">'+(positionSelecting?'Fertig':'Verwalten')+'</button>';
 if(!positionSelecting){tools.innerHTML='';status.textContent='';return;}
 const summary=positionSelectionSummary(model,selectedPositionIds,positionMatchingIds),scope=positionSelectionScope();
 const coverage=selectionCoverage(selectedPositionIds,positionMatchingIds.slice(0,positionLimit),scope);
 const archived=model.positions.filter(p=>p.archived),archivedSelected=archived.filter(p=>selectedPositionIds.includes(p.id)).length;
 const disabled=!summary.currentCount||summary.requiresRefresh||otherTabChangedPortfolio;
 const allArchived=summary.currentCount>0&&summary.currentCount===archivedSelected,mixedArchive=archivedSelected>0&&archivedSelected<summary.currentCount;
 tools.innerHTML=selectionMaster('positionSelectFiltered',coverage,!scope.length)+
  '<button type="button" class="btn outline" data-action="archive-selected" '+(disabled||mixedArchive?'disabled':'')+'>'+(allArchived?'Wiederherstellen':'Archivieren')+'</button>'+
  '<button type="button" class="btn outline selection-danger" data-action="preview-removal" '+(disabled?'disabled':'')+'>Löschen</button>'+
  '<button type="button" class="btn outline" data-action="clear-position-selection" '+(!selectedPositionIds.length?'disabled':'')+'>Auswahl aufheben</button>'+
  (mixedArchive?'<p class="small-help">Aktive und archivierte Positionen gemeinsam ausgewählt. Archivieren und Wiederherstellen benötigen eine einheitliche Auswahl.</p>':'');
 const checkbox=$('positionSelectFiltered');checkbox.checked=coverage.checked;checkbox.indeterminate=coverage.partial;
 status.textContent=summary.selectedCount+' ausgewählt, davon '+summary.inFilterCount+' im aktuellen Filter · '+summary.hiddenCount+' ausgeblendet · '+archivedSelected+' archiviert · Auswahlbereich: '+'gefilterte Positionen'+' ('+scope.length+') · '+selectedPositionIds.filter(id=>positionMatchingIds.slice(0,positionLimit).includes(id)).length+' auf aktueller Seite'+(summary.requiresRefresh?' · Auswahl veraltet. Bitte mit „Fertig“ beenden und neu prüfen.':'');
}
function focusPositionSelection(){($('positionSelectFiltered')||$('positionListHead').querySelector('button'))?.focus();}
function openSelectedPositionArchive(){
 if(busy||saving||loadFailure||otherTabChangedPortfolio)throw Error('Datenstand nicht schreibbar. Bitte erneut prüfen.');
 const ids=positionSelectionSummary(model,selectedPositionIds,positionMatchingIds).currentIds,expected=JSON.stringify(model);
 if(!ids.length||ids.length!==selectedPositionIds.length)throw Error('Auswahl fehlt oder ist veraltet.');
 const items=ids.map(id=>model.positions.find(p=>p.id===id)),states=new Set(items.map(p=>Boolean(p.archived)));if(states.size!==1)throw Error('Aktive und archivierte Positionen getrennt auswählen.');const archived=!items[0].archived;
 showDialog(archived?'Positionen archivieren':'Positionen wiederherstellen','POSITIONEN',
  '<p>'+ids.length+' ausgewählt · '+(archived?'werden archiviert':'werden wiederhergestellt')+'. Nur die Sichtbarkeit ändert sich. Bestände, Werte, Konten, Buchungen, Importe und Historien bleiben unverändert.</p><details open><summary>Betroffene Positionen</summary><ul>'+items.map(p=>'<li>'+esc(p.name)+' · '+esc(model.accounts.find(a=>a.id===p.accountId)?.name||'Konto unbekannt')+' · '+(p.archived?'archiviert':'aktiv')+' → '+(archived?'archiviert':'aktiv')+'</li>').join('')+'</ul></details><label class="selection-check"><input type="checkbox" name="confirmArchive" required>Ich bestätige diese Änderung der Sichtbarkeit.</label>', async values=>{
   if(values.confirmArchive!=='on')throw Error('Archivierung ausdrücklich bestätigen.');
   if(busy||saving||loadFailure||otherTabChangedPortfolio||JSON.stringify(model)!==expected)throw Error('Vorschau veraltet. Bitte erneut öffnen.');
   await portfolioStore.assertCurrent();
   if(busy||saving||loadFailure||otherTabChangedPortfolio||JSON.stringify(model)!==expected)throw Error('Vorschau veraltet. Bitte erneut öffnen.');
   const previous=model,candidate=structuredClone(model);for(const p of items)setPositionArchived(candidate,p.id,archived);
   model=candidate;try{await save();}catch(error){if(model===candidate)model=previous;throw error;}
   selectedPositionIds=[];positionSelecting=false;render();notify(items.length+' Positionen '+(archived?'archiviert':'wiederhergestellt')+'. Bewertung bleibt unverändert.');
  });
 $('saveDialog').textContent=archived?'Archivieren':'Wiederherstellen';$('cancelDialog').focus({preventScroll:true});
}
function openPositionArchive(id){
 if(busy||saving||loadFailure||otherTabChangedPortfolio)throw Error('Datenstand nicht schreibbar. Bitte erneut prüfen.');
 const p=model.positions.find(p=>p.id===id);if(!p)throw Error('Position nicht mehr vorhanden.');
 const archived=!p.archived,expected=JSON.stringify(model);
 showDialog(archived?'Position archivieren':'Position wieder einblenden','POSITIONEN',
  '<p>'+esc(p.name)+'</p><p>Archivieren blendet nur die Position aus der normalen Liste aus. Bestände und ihre Bewertungsregeln in Vermögen und Konten bleiben unverändert; Buchungen, Verknüpfungen und Historie bleiben erhalten.</p>',async()=>{
   if(busy||saving||loadFailure||otherTabChangedPortfolio||JSON.stringify(model)!==expected)throw Error('Vorschau veraltet. Bitte erneut öffnen.');
   await portfolioStore.assertCurrent();
   if(busy||saving||loadFailure||otherTabChangedPortfolio||JSON.stringify(model)!==expected)throw Error('Vorschau veraltet. Bitte erneut öffnen.');
   const candidate=structuredClone(model);setPositionArchived(candidate,id,archived);
   const previous=model;model=candidate;try{await save();}catch(error){if(model===candidate)model=previous;throw error;}
   notify(archived?'Position archiviert. Bewertung bleibt unverändert.':'Position wieder eingeblendet.');
  });
 $('saveDialog').textContent=archived?'Archivieren':'Wieder einblenden';$('cancelDialog').focus({preventScroll:true});
}
function openPositionRemoval(requestedIds=selectedPositionIds){
 openPortfolioRemoval({kind:'position',ids:[...requestedIds],linked:true});
}
function removalConflictMarkup({kind,id,reason}){
 const entry=kind==='journal'?model.journalEntries.find(row=>row.id===id):null;
 const booking=kind==='booking'?model.bookings.find(row=>row.id===id):entry&&model.bookings.find(row=>row.journalEntryId===entry.id);
 const position=kind==='position'?model.positions.find(row=>row.id===id):model.positions.find(row=>row.id===(booking?.positionId??entry?.postings.find(post=>post.positionId)?.positionId));
 const account=kind==='account'?model.accounts.find(row=>row.id===id):null;
 const technical=entry&&position&&['adjust','correction'].includes(entry.type);
 const target=booking||technical?'booking':account?'account':position?'position':null;
 const targetId=booking?.id??(technical?entry.id+':'+position.id:account?.id??position?.id);
 const name=[account?.name??position?.name,booking||entry?calendarDateLabel(booking?.date??entry?.date):'',
  booking||entry?TX_TYPES[booking?.type??entry?.type]||entry?.type:''].filter(Boolean).join(' · ');
 return '<li>'+esc(reason)+' '+(target?linkedDetailAnchor(target,targetId,name||id):esc(name||id))+'</li>';
}
function focusLinkedDetail(){
 const kind=Object.keys(linkedDetailPages).find(key=>linkedDetailPages[key]===page&&linkedDetailId(key));
 if(!kind)return false;
 const id=linkedDetailId(kind);
 const row=kind==='account'?$('providerSettings').querySelector('[data-account-evidence="'+CSS.escape(id)+'"]'):
  kind==='booking'?$('bookingList').querySelector('[data-booking-id="'+CSS.escape(id)+'"]'):
  $('positionList').querySelector('[data-position-id="'+CSS.escape(id)+'"]');
 if(!row){
  const missing=kind==='booking'&&$('linkedBookingMissing');
  if(!missing)return false;
  missing.focus();
  return true;
 }
 const detail=kind==='account'?row:row.querySelector('details');
 if(!detail)return false;
 if(kind==='account')row.closest('.provider-settings-group').open=true;
 detail.open=true;
 const summary=detail.querySelector('summary');
 summary.focus({preventScroll:true});
 summary.scrollIntoView({block:'center',behavior:'instant'});
 return true;
}
async function commitRemoval(request,baseline){
 assertBookingWritable();await portfolioStore.assertCurrent();assertBookingWritable();
 if(JSON.stringify(model)!==baseline)throw Error('Löschvorschau veraltet. Bitte erneut öffnen.');
 const operation={id:uid(),kind:'delete',target:request.kind,count:request.ids.length};
 if(!await save(undefined,{removal:request,bookingOperation:operation}))return;
 selectedPositionIds=[];positionSelecting=false;selectedBookingIds=[];bookingSelecting=false;bookingChangeReceipt=null;
 render();
 showOperationUndo(operation,request.linked?bookingOperationLabel(operation):'Gelöscht',{persistent:!request.linked,linked:request.linked});
}
function openPortfolioRemoval(request,preview=request.linked?previewLinkedPortfolioRemoval(model,request):previewPortfolioRemoval(model,request)){
 assertBookingWritable();
 const baseline=JSON.stringify(model),label={account:'Konto',position:'Position',booking:'Buchung'}[request.kind];
 const title=request.ids.length===1?label+' löschen':(request.kind==='position'?'Positionen':'Buchungen')+' löschen';
 const hints=[];
 if(preview.incoming)hints.push(preview.incoming+' Gegenbuchung'+(preview.incoming===1?' bleibt':'en bleiben')+
  ' mit exakter Menge und Kostenbasis UNKNOWN erhalten.');
 if(preview.detached>preview.incoming)hints.push((preview.detached-preview.incoming)+' weitere Transferverknüpfung'+
  (preview.detached-preview.incoming===1?' wird':'en werden')+' gelöst. Die Gegenbuchung bleibt erhalten.');
 if(preview.unknownSales)hints.push(preview.unknownSales+' spätere'+(preview.unknownSales===1?'r Verkauf behält':' Verkäufe behalten')+
  ' Menge und Erlös. Einstand und realisierter Gewinn werden als UNKNOWN ausgewiesen, soweit die Basis fehlt.');
 const matching=request.kind==='position'&&positionSelecting?new Set(positionMatchingIds):
  request.kind==='booking'&&bookingSelecting?new Set(bookingMatchingIds):null;
 const hidden=matching?preview.items.filter(item=>!matching.has(item.id)).length:0;
 const accounts=hidden?new Map(model.accounts.map(a=>[a.id,a.name])):null;
 const names=preview.items.map(item=>{
  const name=item.name||[item.date,TX_TYPES[item.type],item.positionName].filter(Boolean).join(' · ');
  const detail=hidden?[accounts.get(item.accountId),!matching.has(item.id)&&'ausgeblendet','ID '+item.id].filter(Boolean).join(' · '):'';
  return '<li>'+esc(name)+(detail?' · '+esc(detail):'')+'</li>';
 }).join('');
 const items=(hidden?'<p><strong>'+preview.items.length+' ausgewählt · '+hidden+' außerhalb des aktuellen Filters</strong></p>':'')+
  (preview.items.length>8?'<details id="positionRemovalItems"><summary>'+preview.items.length+
  ' ausgewählte Einträge</summary><ul>'+names+'</ul></details>':'<ul id="positionRemovalItems">'+names+'</ul>');
 if(preview.blocks?.length){
  showDialog(title,'LÖSCHEN',items+'<p>Löschen gesperrt. Prüfe die betroffenen Verknüpfungen.</p><ul id="linkedRemovalConflicts">'+
   preview.blocks.map(removalConflictMarkup).join('')+'</ul>',null,{readOnly:true});
  $('saveDialog').hidden=true;
  $('editDialog').classList.add('position-removal-dialog');
  $('cancelDialog').focus({preventScroll:true});
  return;
 }
 const balances=preview.balances?.map(({name,account,before,after,amount})=>
  '<li>'+esc(account+' · '+name+' · '+before+' → '+after+' EUR ('+(amount.startsWith('-')?'':'+')+amount+' EUR)')+'</li>').join('');
 const members=preview.members?.map(p=>'<li>'+esc(p.name)+'</li>').join('');
 showDialog(title,'LÖSCHEN',items+
  (members?'<details><summary>Zugehörige Positionen ('+preview.members.length+')</summary><ul>'+members+'</ul></details>':'')+
  (request.kind!=='booking'?'<p>'+preview.count+' zugehörige Buchung'+(preview.count===1?' wird':'en werden')+' entfernt.</p>':'')+
  (preview.openingCount?'<p>Eröffnungen werden mit ihren Journalposten entfernt ('+preview.openingCount+').</p>':'')+
  (balances?'<p>Gegenkonten nach der Umkehr</p><ul id="linkedRemovalBalances">'+balances+'</ul>':'')+
  hints.map(hint=>'<p class="small-help">'+esc(hint)+'</p>').join('')+
  (preview.items.some(item=>item.importSource)?'<p class="small-help">Wiederimport gesperrt. Gelöschte Belege bleiben als gelöscht markiert.</p>':''),
  ()=>commitRemoval(request,baseline));
 $('saveDialog').textContent=hints.length?'Trotzdem löschen':'Löschen';
 $('saveDialog').classList.remove('primary');$('saveDialog').classList.add('outline','selection-danger');
 $('editDialog').classList.add('position-removal-dialog');
 $('cancelDialog').focus({preventScroll:true});
}
function groupedList(rows,labelFor,renderRow){
 const parts=[];
 let previous;
 rows.forEach((row,index)=>{
  const label=labelFor(row);
  if(index===0||label!==previous){
   if(index)parts.push('</div></section>');
   parts.push('<section class="list-section"><h3>'+esc(label)+'</h3><div class="list-frame">');
   previous=label;
  }
  parts.push(renderRow(row,index));
 });
 if(rows.length)parts.push('</div></section>');
 return parts.join('');
}
const bookingMonthFormat=new Intl.DateTimeFormat('de-AT',{month:'long',year:'numeric',timeZone:'UTC'});
function bookingMonthLabel(row){
 const month=String(row.date||'').slice(0,7);
 return /^\d{4}-(0[1-9]|1[0-2])$/.test(month)?bookingMonthFormat.format(new Date(month+'-01T00:00:00Z')):'Ohne Datum';
}
function bookingAccountLabels(){
 const providers=new Map(model.providers.map(p=>[p.id,p.name]));
 return new Map(model.accounts.map(a=>[a.id,a.name+' · '+(providers.get(a.providerId)||'Anbieter unbekannt')]));
}
function bookingFilterTypeName(type){
 const select=$('bookingFilterType');
 return type?[...select.options].find(option=>option.value===type)?.textContent:'';
}
function renderSavedBookingFilter(emptyJournal,accounts=bookingAccountLabels()){
 const saved=readSavedBookingFilter(),panel=$('savedBookingFilter'),type=$('bookingFilterType').value;
 const accountName=accounts.get(saved?.accountId),typeName=bookingFilterTypeName(saved?.type);
 const summary=!saved?'Wähle ein Konto und einen Vorgang, um die Kombination zu speichern.':
  accountName&&typeName?accountName+' · '+typeName+' · Aktive Buchungen aus allen Monaten.':
  [!accountName?'Gespeichertes Konto fehlt.':'',!typeName?'Gespeicherter Vorgang fehlt.':'','Vorlage kann nicht angewendet werden.'].filter(Boolean).join(' ');
 panel.hidden=emptyJournal&&!saved;
 if($('savedBookingFilterSummary').textContent!==summary)$('savedBookingFilterSummary').textContent=summary;
 const apply=$('applySavedBookingFilter');
 apply.hidden=!saved;
 apply.disabled=!(accountName&&typeName);
 const save=$('saveBookingFilter');
 save.hidden=emptyJournal;
 save.disabled=!accounts.has(bookingAccount)||!type||
  (bookingAccount===saved?.accountId&&type===saved?.type);
 save.textContent=saved?'Vorlage ersetzen':'Konto und Vorgang speichern';
 $('clearBookingFilter').hidden=emptyJournal||!(bookingAccount||type);
 $('removeSavedBookingFilter').hidden=!saved;
}
$('bookingFilterAccount').addEventListener('change',event=>{
 bookingAccount=event.target.value;
 bookingLimit=100;
 renderBookings();
});
$('saveBookingFilter').addEventListener('click',()=>{
 const type=$('bookingFilterType').value;
 if(!bookingAccountLabels().has(bookingAccount)||!bookingFilterTypeName(type))return;
 try{
  writeSavedBookingFilter({accountId:bookingAccount,type});
  renderSavedBookingFilter(!hasJournalBookings());
  $('applySavedBookingFilter').focus();
 }catch{notify('Filter konnte lokal nicht gespeichert werden.',true);}
});
$('applySavedBookingFilter').addEventListener('click',()=>{
 const saved=readSavedBookingFilter();
 if(!bookingAccountLabels().has(saved?.accountId)||!bookingFilterTypeName(saved?.type))return;
 bookingAccount=saved.accountId;
 $('bookingFilterType').value=saved.type;
 $('bookingArchiveFilter').value='active';
 $('bookingSearch').value='';
 bookingMonth='';
 bookingLimit=100;
 renderBookings();
 notify('Filter angewendet · aktive Buchungen aus allen Monaten.');
});
$('clearBookingFilter').addEventListener('click',()=>{
 bookingAccount='';
 $('bookingFilterType').value='';
 bookingLimit=100;
 renderBookings();
 $('bookingFilterAccount').focus();
});
$('removeSavedBookingFilter').addEventListener('click',()=>{
 try{
  writeSavedBookingFilter(null);
  renderSavedBookingFilter(!hasJournalBookings());
  ($('savedBookingFilter').hidden?$('openCSVImport'):$('savedBookingFilter').querySelector('summary')).focus();
 }catch{notify('Filter konnte lokal nicht entfernt werden.',true);}
});
function renderBookings(){
 renderBookingUndo();
 renderImportBatches();
 const hasExportableBookings=model.bookings.length||model.journalEntries.length||
  model.flatexNetRemovals?.length||model.csvSourceState?.links.length;
 $('exportBookingCSV').hidden=!hasExportableBookings;
 const result=portfolioStore.csvImport;
 const importStatus=$('bookingImportResult');
 const importMessage=result?.state==='committed'?result.count+(result.count===1?' Buchung importiert':' Buchungen importiert')+
  (result.duplicates?' · '+result.duplicates+' schon vorhanden':''):result?.state==='pending'?'Letzter Import noch offen. Wähle die CSV erneut.':
  result?.state==='reverted'?'Import rückgängig gemacht.':'';
 if(importStatus.textContent!==importMessage)importStatus.textContent=importMessage;
 importStatus.classList.remove('visually-hidden');
 const historyRows=bookingHistoryRows(model),emptyJournal=!historyRows.length;
 const accounts=bookingAccountLabels(),accountOptions=[['','Alle Konten'],...accounts];
 if(bookingAccount&&!accounts.has(bookingAccount))accountOptions.push([bookingAccount,'Gewähltes Konto fehlt']);
 $('bookingFilterAccount').innerHTML=options(accountOptions,bookingAccount);
 renderSavedBookingFilter(emptyJournal,accounts);
 const transferChoices=transferDialogChoices(model),hasMatched=model.bookings.some(b=>b.transferMatch);
 $('bookingTransferHint').textContent=loadFailure?'Gespeicherte Daten sind nicht lesbar. Zuerst unter Mehr die Wiederherstellung prüfen.':otherTabChangedPortfolio?'Der Datenstand wurde in einem anderen Tab geändert. Vor dem Abgleich neu laden.':!historyRows.length?'Erfasse oder importiere zuerst eine Buchung.':!transferChoices.hasOwnCash?'Noch keine Guthabenposition auf einem eigenen Geldkonto vorhanden. Wallet- und Wertpapiertransfers werden hier nicht zugeordnet.':!transferChoices.outgoing.length?'Keine offenen Geldkonto-Auszahlungen. '+(hasMatched?'Vorhandene Zuordnungen bleiben in der Prüfung zugänglich.':'Erfasse oder importiere passende Geldbewegungen vor dem Abgleich.'):'Vorhandene Geldkonto-Auszahlungen mit belegten Eingängen abgleichen. Wallet- und Wertpapiertransfers bleiben getrennt.';
 const incomeFilters={year:incomeYear,accountId:incomeAccount},incomeReport=bookedAnnualOverview(model,incomeFilters);
 $('bookingIncome').oninput=compareAnnualInput;
 $('bookingIncome').innerHTML=annualOverviewMarkup(model,incomeFilters,incomeLimit,incomeReport);
 const query=$('bookingSearch').value.trim().toLocaleLowerCase('de'),type=$('bookingFilterType').value;
 const archived=new Set(model.bookingPresentation?.archivedIds||[]),archiveFilter=$('bookingArchiveFilter').value;
 const scoped=historyRows.filter(b=>archiveFilter==='all'||archived.has(b.id)===(archiveFilter==='archived'));
 const months=[...new Set(historyRows.map(b=>b.date.slice(0,7)).filter(m=>/^\d{4}-(0[1-9]|1[0-2])$/.test(m)))].sort().reverse();
 if(bookingMonth===null||bookingMonth&&!months.includes(bookingMonth))bookingMonth='';
 const monthRows=bookingMonth?scoped.filter(b=>b.date.startsWith(bookingMonth+'-')):scoped;
 $('summaryMonth').innerHTML=options([['','Alle Monate'],...months.map(m=>[m,bookingMonthLabel({date:m+'-01'})])],bookingMonth);
 $('summaryMonth').closest('label').hidden=!months.length;
 $('bookingPanel').classList.toggle('empty-ledger',emptyJournal);
 const positions=new Map(model.positions.map(p=>[p.id,p]));
 const list=monthRows.filter(b=>(!bookingAccount||(accounts.has(bookingAccount)&&positions.get(b.positionId)?.accountId===bookingAccount))&&
  (!type||b.type===type||(type==='transfer'&&b.transferMatch))&&(!query||
  [b.positionName,positions.get(b.positionId)?.name,b.notes,b.type,bookingTypeLabel(b),b.date,calendarDateLabel(b.date),b.transferMatch?'Interner Transfer '+b.transferMatch.reference:'']
   .some(x=>String(x||'').toLocaleLowerCase('de').includes(query))));
 if(page==='bookings')renderBookingHead(list,emptyJournal,incomeReport.allRecords);
 const visible=list.slice(0,bookingLimit),linkedId=page==='bookings'?linkedDetailId('booking'):'';
 if(linkedId&&!visible.some(row=>row.id===linkedId)){
  const row=historyRows.find(b=>b.id===linkedId);
  if(row)visible.unshift(row);
 }
 const rowReasons=bookingRowsActionReasons(model,visible.map(b=>b.id),{direct:!bookingSelecting});
 const sales=new Map(),sequences=new Map(model.journalEntries.map(entry=>[entry.id,entry.sequence]));
 for(const booking of model.bookings){
  if(booking.type!=='sell')continue;
  const list=sales.get(booking.positionId)||[];
  list.push(booking);sales.set(booking.positionId,list);
 }
 const lookups={rowReasons,sales,sequences,journals:new Map(model.journalEntries.map(e=>[e.id,e])),purchaseLinks:purchaseReceiptBookings(model),archived,transferGroups:confirmedCashTransferGroups(model,visible),bookings:new Map(model.bookings.map(b=>[b.id,b])),positions,accounts:new Map(model.accounts.map(a=>[a.id,a]))};
 bookingMatchingIds=list.map(b=>b.id);renderBookingManagement(historyRows);
 const bookingList=$('bookingList'),csvButton=$('openCSVImport');
 if(bookingList.contains(bookingActions))bookingActionsHome.append(bookingActions);
 bookingActions.classList.toggle('toolbar-buttons',emptyJournal);
 if(bookingActions.firstElementChild!==csvButton)bookingActions.prepend(csvButton);
 const startCard=emptyJournal?
  '<article class="booking-start-card portfolio-start-card" aria-labelledby="bookingStartTitle"><h2 id="bookingStartTitle">Mit Buchungen starten</h2>'+
  '<p>Deine Positionen und Depotwerte funktionieren auch ohne vollständige Historie. Du kannst ab jedem Bewertungstag beginnen, etwa mit deinem nächsten Sparplan oder der nächsten Ausschüttung.</p>'+
  '<h3>Das schaltet Buchungen frei</h3><ul>'+
  '<li>'+svg('chart-no-axes-combined',18)+'<div><strong>Netto-Cashflow</strong><span>Im Buchungsheader siehst du Käufe abzüglich Verkäufen sowie Erträge nach Gebühren und Steuern für deine Auswahl.</span></div></li>'+
  '<li>'+svg('bookings',18)+'<div><strong>Erträge &amp; Abzüge</strong><span>Unter „Erträge“ findest du Dividenden, Zinsen, Gebühren und Steuern getrennt.</span></div></li>'+
  '<li>'+svg('history',18)+'<div><strong>Bereinigte Rendite</strong><span>Mit belegten Geldflüssen und Bewertungsdaten zeigt „Verlauf“ deine Rendite als IZF und TTWROR.</span></div></li>'+
  '</ul><p class="booking-csv-note">Der CSV-Import erkennt je nach Auszug Datum, Buchungstyp, ISIN oder Name, Betrag sowie optionale Gebühren und Steuern.</p></article>':'';
 const rowsMarkup=visible.length?groupedList(visible,bookingMonthLabel,b=>bookingManagementRow(b,archived.has(b.id),lookups))+
  (list.length>bookingLimit?'<div class="empty"><button type="button" class="btn outline" data-action="more-bookings">Weitere '+Math.min(100,list.length-bookingLimit)+' Vorgänge anzeigen</button></div>':''):
  emptyJournal?'':'<div class="empty booking-filter-empty"><p>Keine Buchungen für diese Auswahl</p>'+
   ((bookingMonth||query)?
    '<button type="button" class="btn tonal" data-action="reset-booking-month">Alle Monate anzeigen</button>':
    '<button type="button" class="btn tonal" data-action="reset-booking-filters">Filter zurücksetzen</button>')+'</div>';
 const missingLink=linkedId&&!visible.some(row=>row.id===linkedId)?
  '<p id="linkedBookingMissing" tabindex="-1">Die verlinkte Buchung ist im aktuellen Journal nicht verfügbar.</p>':'';
 bookingList.innerHTML=missingLink+startCard+rowsMarkup;
 if(emptyJournal)bookingList.querySelector('.booking-start-card>p').after(bookingActions);
}
function bookingWritable(){return !busy&&!saving&&!loadFailure&&!otherTabChangedPortfolio;}
function assertBookingWritable(){if(!bookingWritable())throw Error('Datenstand nicht schreibbar. Abruf abwarten oder neu laden.');}
function bookingManagementRow(row,archived,lookups){
 const checks=lookups.rowReasons.get(row.id),label=calendarDateLabel(row.date)+' · '+(row.positionName||model.positions.find(p=>p.id===row.positionId)?.name||row.positionId);
 const edit=lookups.bookings.has(row.id)?'<button type="button" class="link-button detail-edit" data-booking-row-action="edit" data-id="'+esc(row.id)+'" aria-label="'+esc(label+' · Buchung bearbeiten')+'" '+(loadFailure||otherTabChangedPortfolio?'disabled':'')+'>Bearbeiten</button>':'<span class="reference-protection">Geschützt · Buchungsdetails ansehen.</span>';
 const controls=bookingSelecting?'<div class="position-card-tools booking-row-tools"><label class="selection-check"><input type="checkbox" data-booking-select="'+esc(row.id)+'" '+(selectedBookingIds.includes(row.id)?'checked':'')+' aria-label="'+esc(label+' auswählen')+'"></label></div>':'';
 const original=lookups.bookings.get(row.id),position=lookups.positions.get(row.positionId),account=position&&lookups.accounts.get(position.accountId);
 const eligible=original&&!original.opening&&['withdraw','deposit'].includes(original.type)&&position?.kind==='cash'&&!position.wallet?.enabled&&account?.providerId===position.providerId;
 const match=original?.transferMatch,transferGroup=lookups.transferGroups.get(match?.id);
 const transferAction=transferGroup?.issue?'':match?'<div class="booking-transfer-actions"><button type="button" class="btn outline" data-action="booking-transfer" data-id="'+esc(row.id)+'" '+(!bookingWritable()?'disabled':'')+'>Zuordnung ansehen / aufheben</button></div>':eligible?'<div class="booking-transfer-actions"><button type="button" class="btn outline" data-action="booking-transfer" data-id="'+esc(row.id)+'" '+(!bookingWritable()?'disabled':'')+'>Als internen Transfer zuordnen</button><p class="small-help">Mögliche Gegenbuchungen prüfen. Betrag und Datum allein sind kein Beleg.</p></div>':'';
 const evidence=bookingPurchaseEvidence(model,row.id,lookups.purchaseLinks);
 const evidenceAction=evidence?'<button type="button" class="btn outline" data-action="booking-purchase-evidence" data-id="'+esc(row.id)+'">Gespeicherte Kaufbelege ansehen</button>':'';
 const bankCredit=eligible&&!match&&original.type==='deposit'&&original.importSource?.sourceId?.startsWith('flatex-native-v1:account:');
 const incoming=ledgerIncomingCandidate(model,original,lookups.journals.get(original?.journalEntryId),position);
 const estimate=original?.incomingValuation;
 const incomingAction=incoming?'<button type="button" class="btn outline" data-action="ledger-incoming-valuation" data-id="'+esc(row.id)+'" '+(!bookingWritable()?'disabled':'')+'>'+
  (estimate?.status==='estimated'?(estimate.basis==='daily'?'~ Tageskurs bei Eingang':'~ Manuell geschätzter Eingang'):'Externe Einlage bewerten')+'</button>'+
  (estimate?.status==='unvalued'?'<p class="small-help">Externe Einlage · unbewertet</p>':''):'';
 const direct=!bookingSelecting&&original?[
  incomingAction,
  bankCredit?'<button type="button" class="btn outline" data-action="cash-credit-transfer" data-id="'+esc(original.id)+'">Als eigene Umbuchung verknüpfen</button>':'',
  !checks.edit?.length?bookingDirectButton(row.id,'edit-direct','Bearbeiten',label):'',
  bookingDirectButton(row.id,'remove-direct','Löschen',label),
 ].join(''):'';
 const restrictions=[...new Set([...checks.notes,...(checks.edit??[])])].join(' ');
 return '<article class="booking-management-row" data-booking-id="'+esc(row.id)+'" aria-label="'+esc(label)+'">'+controls+bookingRowMarkup(row,model,{archived,managementReason:restrictions,editAction:bookingSelecting?edit:'',transferAction:transferAction+evidenceAction,transferGroup,archivedIds:lookups.archived,detailsAvailable:Boolean(evidence)||Boolean(match)||bookingSelecting||Boolean(restrictions)||linkedDetailId('booking')===row.id})+(direct?'<div class="booking-direct-actions">'+direct+'</div>':'')+'</article>';
}
function bookingTransferFocusFallback(button){
 const row=[...$('bookingList').querySelectorAll('[data-booking-id]')].find(el=>el.dataset.bookingId===button?.dataset.id),summary=row?.querySelector('.booking-meta>summary');
 return summary||$('sectionNav').querySelector('[aria-current]')||$('bookingSearch');
}
function importBatchLabel(batch){
 const date=new Date(batch.at).toLocaleString('de-AT',{dateStyle:'short',timeStyle:'medium'});
 return date+' · '+(batch.count===1?'1 Buchung':batch.count+' Buchungen');
}
function renderImportBatches(){
 const batches=model.csvSourceState?.batches??[],select=$('importBatchSelect'),previous=select.value;
 const unidentified=hasUnidentifiedImports(model);
 $('importBatchManagement').hidden=!batches.length&&!unidentified;
 $('importBatchControls').hidden=!batches.length;
 const availability=$('importBatchUnavailable');
 availability.textContent=!portfolioStore.isIndexedDB?'Die Stapelrücknahme benötigt den transaktionalen Browserspeicher.':
  unidentified?'Importierte Buchungen ohne eindeutige Stapel-ID sind von der Rücknahme ausgeschlossen.':'';
 availability.hidden=!availability.textContent;
 const labels=batches.map(importBatchLabel),counts=new Map();
 for(const label of labels)counts.set(label,(counts.get(label)??0)+1);
 const choices=batches.map((batch,i)=>[batch.id,labels[i]+(counts.get(labels[i])>1?' · '+batch.id.slice(0,8):'')]).reverse();
 choices.unshift(['','Importstapel auswählen']);
 if(select.options.length!==choices.length||choices.some(([id,label],i)=>select.options[i].value!==id||select.options[i].text!==label)){
  select.innerHTML=options(choices);
 }
 select.value=batches.some(batch=>batch.id===previous)?previous:'';
 $('previewImportBatch').disabled=!select.value;
}
function openImportBatchUndo(id){
 const preview=previewImportBatchUndo(model,id);
 if(!preview.batch)return notify(preview.reason,true);
 const reason=!portfolioStore.isIndexedDB?'Die Stapelrücknahme benötigt den transaktionalen Browserspeicher.':
  otherTabChangedPortfolio?'Datenstand in einem anderen Tab geändert. Bitte diesen Tab neu laden.':preview.reason;
 const heading='<p><strong>'+esc(importBatchLabel(preview.batch))+'</strong></p>';
 const balances=preview.balances?.map(row=>'<li>'+esc(row.account+' · '+row.name+' · '+row.before.replace('.',',')+' → '+row.after.replace('.',',')+' '+row.unit)+'</li>').join('');
 const revision=portfolioStore.revision;
 showDialog('Importstapel zurücknehmen','BUCHUNGEN',heading+(reason?'<p role="status">Rücknahme gesperrt. '+esc(reason)+'</p>':
  '<p>Nur dieser Stapel wird zurückgenommen.</p><p>Buchungszeitraum '+esc(preview.from===preview.to?preview.from:preview.from+' bis '+preview.to)+'</p><ul>'+balances+'</ul>'+
  '<label class="selection-check"><input type="checkbox" name="confirmBatchUndo" required>Ich bestätige die Rücknahme dieses Importstapels.</label>'),
 async consent=>{
  if(reason||consent.confirmBatchUndo!=='on')throw Error(reason||'Bestätigung fehlt.');
  if(otherTabChangedPortfolio)throw Error('Datenstand in einem anderen Tab geändert. Bitte diesen Tab neu laden.');
  assertBookingWritable();
  if(await save(undefined,{resetFilter:false,importBatchReversal:{id,revision},
   bookingOperation:{id:uid(),kind:'import-reversal',count:preview.batch.count},csvImport:null})){
   closeDialog({force:true});
   ($('importBatchManagement').hidden?$('openCSVImport'):$('importBatchSelect')).focus({preventScroll:true});
   notify('Importstapel zurückgenommen.');
  }
  return false;
 },{readOnly:Boolean(reason)});
 if(reason){editor.submitBlocked=true;$('saveDialog').hidden=true;}
 else $('saveDialog').textContent='Importstapel zurücknehmen';
}
function renderBookingManagement(rows=bookingHistoryRows(model)){
 const root=$('bookingManagementTools'),head=$('bookingListHead');
 const active=portfolioStore.bookingUndo;
 const hasUndo=active&&['edit','delete'].includes(active.kind)&&!active.target&&!active.bookingId||canUndoBookingChange(model,bookingChangeReceipt);
 $('bookingTransferAction').disabled=!bookingWritable()||!rows.length;
 if(!rows.length&&!hasUndo){bookingSelecting=false;selectedBookingIds=[];head.innerHTML='<h2>Buchungen</h2>';root.innerHTML='';return;}
 const button=(action,label,disabled=false,extra='')=>'<button type="button" class="btn outline '+extra+'" data-booking-manage="'+action+'" '+(disabled?'disabled':'')+'>'+label+'</button>';
 head.innerHTML='<h2>Buchungen</h2>'+(rows.length?'<button type="button" class="btn light" data-booking-manage="'+(bookingSelecting?'cancel':'select')+'" aria-controls="bookingManagementTools bookingList" aria-pressed="'+bookingSelecting+'">'+(bookingSelecting?'Fertig':'Verwalten')+'</button>':'');
 if(!bookingSelecting)root.innerHTML='';
 else{
  const summary=bookingSelectionSummary(model,selectedBookingIds,bookingMatchingIds),blocked=!bookingWritable()||summary.requiresRefresh||!summary.currentCount;
  const coverage=selectionCoverage(selectedBookingIds,bookingMatchingIds.slice(0,bookingLimit),bookingMatchingIds),selected=new Set(selectedBookingIds),archiveIds=new Set(model.bookingPresentation?.archivedIds||[]),allArchived=selectedBookingIds.length>0&&selectedBookingIds.every(id=>archiveIds.has(id)),mixedArchive=selectedBookingIds.some(id=>archiveIds.has(id))&&selectedBookingIds.some(id=>!archiveIds.has(id));
  const removeReason=blocked?'Zuerst eine aktuelle Auswahl treffen.':'';
  const archiveLimitReason=summary.currentCount>5000?'Archivieren und Wiederherstellen: Höchstens 5.000 Buchungen je Vorgang. Wähle eine kleinere Teilmenge.':'';
  root.innerHTML='<div class="settings-actions">'+selectionMaster('bookingSelectFiltered',coverage,!bookingMatchingIds.length)+button('archive',allArchived?'Wiederherstellen':'Archivieren',blocked||mixedArchive||summary.currentCount>5000)+button('remove','Löschen',!!removeReason,'selection-danger')+button('clear','Auswahl aufheben',!selectedBookingIds.length)+'</div><p class="small-help" role="status" id="bookingSelectionStatus">'+summary.selectedCount+' ausgewählt · '+bookingMatchingIds.length+' gefiltert'+(summary.hiddenCount?' · '+summary.hiddenCount+' ausgeblendet':'')+' · '+selectedBookingIds.filter(id=>archiveIds.has(id)).length+' archiviert · '+selectedBookingIds.filter(id=>bookingMatchingIds.slice(0,bookingLimit).includes(id)).length+' auf aktueller Seite'+(summary.requiresRefresh?' · Auswahl veraltet. Bitte neu prüfen.':'')+'</p>'+(archiveLimitReason?'<p class="small-help" id="bookingBlocked-archive">'+esc(archiveLimitReason)+'</p>':'')+(mixedArchive?'<p class="small-help">Aktive und archivierte Buchungen gemeinsam ausgewählt. Archivieren und Wiederherstellen benötigen eine einheitliche Auswahl.</p>':'')+(removeReason&&summary.selectedCount?'<p class="small-help" id="bookingBlocked-remove">'+esc(removeReason)+'</p>':'' );
  const archive=root.querySelector('[data-booking-manage="archive"]');archive.title=archiveLimitReason;if(archiveLimitReason)archive.setAttribute('aria-describedby','bookingBlocked-archive');
  const remove=root.querySelector('[data-booking-manage="remove"]');remove.title=removeReason;if(removeReason&&summary.selectedCount)remove.setAttribute('aria-describedby',$('bookingBlocked-removeSummary')?'bookingBlocked-removeSummary':'bookingBlocked-remove');
 }
 if(hasUndo)root.innerHTML+='<div class="settings-actions">'+button('undo','Letzte Buchungsänderung rückgängig',!bookingWritable())+'</div>';
 const logs=model.journalEntries.filter(e=>e.type==='booking-management-audit'&&e.managementAudit);
 if(logs.length)root.innerHTML+='<details class="performance-details"><summary><span>Änderungsnachweise ('+logs.length+')</span></summary><div class="performance-details-body">'+logs.slice(-20).reverse().map(e=>'<p>'+esc(e.date+' · '+e.managementAudit.action+' · '+e.managementAudit.reason)+' · '+esc(e.managementAudit.originals.map(x=>x.booking.id).join(', '))+'</p>').join('')+'</div></details>';
 if(bookingSelecting){const coverage=selectionCoverage(selectedBookingIds,bookingMatchingIds.slice(0,bookingLimit),bookingMatchingIds),checkbox=$('bookingSelectFiltered');checkbox.checked=coverage.checked;checkbox.indeterminate=coverage.partial;}
}
function bookingDirectButton(id,action,label,bookingLabel){
 return '<button type="button" class="link-button" data-booking-row-action="'+action+'" data-id="'+esc(id)+'" aria-label="'+esc(label+' · '+bookingLabel)+'">'+label+'</button>';
}
function bookingRowAction(id,action){
 return [...$('bookingList').querySelectorAll('[data-booking-row-action]')].find(b=>b.dataset.id===id&&b.dataset.bookingRowAction===action);
}
function openLedgerIncomingValuation(id){
 assertBookingWritable();
 const owner=model,b=owner.bookings.find(x=>x.id===id);
 const entry=owner.journalEntries.find(x=>x.id===b?.journalEntryId),p=owner.positions.find(x=>x.id===b?.positionId);
 if(!ledgerIncomingCandidate(owner,b,entry,p))throw Error('Dieser Zugang kann nicht als externe Einlage bewertet werden.');
 const revision=portfolioStore.revision,view=valuationView(),quote=ledgerIncomingDayQuote(view,p,b.date);
 const current=b.incomingValuation;
 const known=Boolean(p.coinId&&ledgerIncomingCoinId(p));
 const proposed=current?.basis==='manual'?current.unitPriceEURExact:quote?.price??(current?.coinId===p.coinId?current.unitPriceEURExact:null);
 showDialog('Externe Krypto-Einlage bewerten','BUCHUNGEN',
  '<p>Nur bestätigen, wenn der Zugang von außerhalb deines Portfolios stammt. Eigene Umbuchungen und Swaps nicht bewerten.</p>'+
  '<p class="small-help">'+(quote?'~ Tageskurs bei Eingang: '+esc(quote.price.replace('.',','))+' EUR je Stück · '+esc(quote.source):
   'Kein sicherer Tageskurs für den Eingangstag verfügbar.')+' Kein Kauf- oder Steuernachweis.</p>'+
  '<label class="selection-check"><input type="checkbox" name="externalIncoming" '+(current?'checked':'')+'>Das ist eine externe Einlage.</label>'+
  (known?field('EUR je Stück (optional überschreiben)','incomingPrice',(proposed??'').replace('.',','),'text','inputmode="decimal"'):''),
 async values=>{
  assertBookingWritable();await portfolioStore.assertCurrent();assertBookingWritable();
  if(model!==owner||portfolioStore.revision!==revision)throw Error('Datenstand geändert. Bitte erneut öffnen.');
  const draft=structuredClone(model),next=draft.bookings.find(x=>x.id===id);
  if(values.externalIncoming!=='on')delete next.incomingValuation;
  else{
   const input=values.incomingPrice?.trim(),price=input?exactDecimal(units(normalizeCSVNumber(input))):null;
   if(price!==null&&(units(price)<=0n||price.length>44))throw Error('Bitte einen positiven EUR-Kurs eingeben.');
   const basis=price&&(current?.basis==='manual'||price!==quote?.price&&price!==current?.unitPriceEURExact)?'manual':'daily';
   next.incomingValuation={status:price?'estimated':'unvalued',basis,coinId:known?p.coinId:'',unitPriceEURExact:price};
  }
  await saveBookingOperation(draft,'edit',1,'Bewertung des Zugangs gespeichert',id);
 });
}
function openDirectBookingEdit(id){
 assertBookingWritable();
 const booking=model.bookings.find(b=>b.id===id),expectedModel=JSON.stringify(model);
 if(bookingChangePermissions(model,id).edit.length)throw Error('Diese Buchung benötigt eine gesonderte Prüfung.');
 const position=model.positions.find(p=>p.id===booking.positionId);
 const trade=position?.kind!=='cash'&&!booking.opening?tradeReplayDestinations(model):null;
 const optionLabel=bookingPositionLabel;
 const select=(label,key,values,current)=>'<label class="field"><span>'+label+'</span><select name="'+key+'">'+options(values,current)+'</select></label>';
 const cashAccounts=model.positions.filter(p=>p.kind==='cash'&&p.currency==='EUR'&&!p.wallet?.enabled&&
  !p.representedByPositionId&&(!booking.importSource||p.accountId===booking.accountId));
 const openingFields=booking.opening?
  select('Eröffnungsgrenze','boundary',OPENING_BOUNDARIES,booking.opening.boundary)+
  field('Belegter Zeitpunkt mit Zeitzone','time',booking.opening.time??'','text','placeholder="2026-01-05T13:00+01:00"')+
  (booking.type==='deliver_in'?
   field('Belegter Marktwert bei Eröffnung (EUR)','marketValueEUR',booking.opening.marketValueEURExact??'','text','inputmode="decimal"')+
   field('Bekannter Einstandswert (EUR)','costBasisEUR',booking.opening.costBasisEURExact??'','text','inputmode="decimal"'):
   position.currency==='EUR'?'':field('EUR je '+esc(position.currency),'fxRate',booking.fxRate,'text','required inputmode="decimal"')):'';
 const destinations=booking.opening?openingFields:trade?(
  select('Buchungsart','type',['buy','sell'].map(type=>[type,TX_TYPES[type]]),booking.type)+
  select('Anlage und Depot','positionId',trade.assets.filter(p=>!booking.importSource||p.id===booking.positionId).map(p=>[p.id,optionLabel(p)]),position.id)+
  (trade.settlements.length?select('Verrechnungskonto','cashPositionId',[['','Ohne Verrechnungskonto'],
   ...trade.settlements.map(p=>[p.id,optionLabel(p)])],booking.cashPositionId??''):'')
 ):select('Buchungsart','type',['deposit','withdraw','dividend','interest','fee','tax'].map(type=>[type,TX_TYPES[type]]),booking.type)+
  select('Geldkonto','positionId',cashAccounts.map(p=>[p.id,optionLabel(p)]),position.id);
 showDialog('Buchung bearbeiten','BUCHUNGEN',
  field(position?.kind==='cash'?'Betrag in '+position.currency:'Menge','quantity',booking.quantityExact,'text','required inputmode="decimal"')+
  field('Buchungsdatum','date',booking.date,'date','required')+destinations+
  (position?.kind==='cash'||booking.opening?'':field('Kurs in EUR','unitPrice',exactDecimal(units(booking.unitPrice)),'text','required inputmode="decimal"')+
   field('Gebühr in EUR','feeEUR',booking.feeEUR,'text','required inputmode="decimal"')+
   field('Steuer in EUR','taxEUR',booking.taxEUR,'text','required inputmode="decimal"'))+
  field('Notiz','notes',booking.notes||'','text','maxlength="180"'),async values=>{
   assertBookingWritable();await portfolioStore.assertCurrent();assertBookingWritable();
   for(const key of ['quantity','unitPrice','feeEUR','taxEUR','marketValueEUR','costBasisEUR','fxRate'])if(values[key]!==undefined&&values[key]!=='')values[key]=normalizeCSVNumber(values[key]);
   if(values.cashPositionId==='')values.cashPositionId=null;
   const request=bookingEditRequest(booking,{...values,reason:'Buchung bearbeitet'});
   const {candidate}=prepareBookingChange(model,request,{expectedModel,confirmed:true});
   await saveBookingOperation(candidate,'edit',1,undefined,id);
   dialogOpener=bookingRowAction(id,'edit-direct')||$('openCSVImport');
  });
}
async function changeBookingDirect(button,event){
 if(directBookingPending||event.detail&&(event.detail>1||performance.now()<bookingDeleteClickAfter))return;
 assertBookingWritable();
 const request={kind:'booking',ids:[button.dataset.id]},baseline=JSON.stringify(model),preview=previewPortfolioRemoval(model,request);
 if(preview.detached||preview.unknownSales){openPortfolioRemoval(request,preview);return;}
 directBookingPending=true;button.disabled=true;
 try{
  await commitRemoval(request,baseline);
  bookingDeleteClickAfter=performance.now()+450;
  $('undoBookingAction').focus({preventScroll:true});
 }finally{directBookingPending=false;button.disabled=false;}
}
function openBookingArchive(ids,archived=true){
 assertBookingWritable();const expectedModel=JSON.stringify(model),preview=previewBookingArchive(model,ids,archived);
 showDialog(archived?'Buchungen archivieren':'Buchungen wiederherstellen','NUR SICHTBARKEIT',
  (model.version===3&&archived?'<p class="small-help">Archivdaten benötigen eine aktuelle FolioLab-Version. Ältere Versionen können die neue Sicherung nicht laden. Bewahre eine vorhandene Sicherung auf.</p>':'')+'<p>'+ids.length+' ausgewählt · '+preview.changed+' werden '+(archived?'archiviert':'wieder eingeblendet')+'. Bereits passende Einträge bleiben unverändert.</p><p>Nur die Anzeige in der Buchungsübersicht ändert sich. Bestände, Kontosalden, Gebühren, Steuern, Einstandswerte, Geldflüsse, Rendite und Historien bleiben unverändert. Originalimporte und Quellidentitäten bleiben erhalten. Archivierte Buchungen sind über den Archivfilter erreichbar. Das ist kein Ausschluss aus Berechnungen.</p><details open><summary>Betroffene Buchungen</summary><ul>'+preview.items.map(b=>'<li>'+esc(b.date+' · '+(model.positions.find(p=>p.id===b.positionId)?.name||b.positionId))+' · '+(b.wasArchived?'archiviert':'aktiv')+' → '+(archived?'archiviert':'aktiv')+'</li>').join('')+'</ul></details><label class="selection-check"><input type="checkbox" name="confirmBookingArchive" required>Ich bestätige diese Änderung der Sichtbarkeit.</label>',async values=>{
   assertBookingWritable();await portfolioStore.assertCurrent();assertBookingWritable();
   const {candidate,receipt}=prepareBookingArchive(model,{ids,archived},{expectedModel,confirmed:values.confirmBookingArchive==='on'});
   model=candidate;await save();bookingChangeReceipt=receipt;selectedBookingIds=[];bookingSelecting=false;renderBookings();notify(archived?'Buchungen archiviert. Finanzwerte unverändert.':'Buchungen wieder eingeblendet. Finanzwerte unverändert.');
  });$('saveDialog').textContent=archived?'Archivieren':'Wiederherstellen';$('saveDialog').disabled=!preview.changed;
}
function openBookingChange(action,requestedIds=selectedBookingIds){
 if(action==='remove'){openPortfolioRemoval({kind:'booking',ids:[...requestedIds]});return;}
 assertBookingWritable();
 const ids=[...requestedIds],expectedModel=JSON.stringify(model),b=model.bookings.find(b=>b.id===ids[0]);
 if(!ids.length)throw Error('Zuerst Buchungen auswählen.');
 if(action!=='remove'&&(!b||ids.length!==1))throw Error('Genau eine vorhandene Buchung auswählen.');
 const permissions=b?bookingChangePermissions(model,b.id):null,economic=action==='edit'&&!permissions.edit.length,notesAllowed=permissions&&!permissions.notes.length;
 const position=model.positions.find(p=>p.id===b?.positionId),account=model.accounts.find(a=>a.id===position?.accountId),provider=model.providers.find(p=>p.id===account?.providerId);
 const opener=document.activeElement;
 showDialog(action==='remove'?'Buchungen löschen':'Buchung bearbeiten','BUCHUNGEN',
  '<p>'+ids.length+' ausgewählt. Die Vorschau prüft Herkunft, Referenzen und Auswirkungen vor dem Speichern.</p>'+field('Belegreferenz oder Begründung','reason','','text','required maxlength="180"')+
  (action==='edit'?'<p class="small-help">'+esc((TX_TYPES[b.type]||b.type)+' · '+(position?.name||b.positionName)+' · '+(provider?.name||'Anbieter unbekannt')+' / '+(account?.name||'Konto unbekannt'))+'</p>'+field(economic?(position?.kind==='cash'?'Betrag in EUR':'Menge'):'Menge / Betrag (Original)','quantity',b.quantityExact,'text',economic?'required inputmode="decimal"':'disabled')+field('Buchungsdatum','date',b.date,'date',economic?'required':'disabled')+(!economic?'<p class="small-help">Betrag und Datum sind geschützt.</p><details class="performance-details"><summary>Grund der Einschränkung</summary><div class="performance-details-body">'+esc(permissions.edit.join(' '))+'</div></details>':'')+'<details class="performance-details"><summary><span>Weitere Felder und fachliche Grenzen</span></summary><div class="performance-details-body"><p>Typ, Anlage, Anbieter/Konto, Preis/Währung, Gebühren/Steuern und Transferzuordnungen sind für bestehende Vorgänge hier nicht änderbar. Diese Felder können für diese Buchung derzeit nicht sicher geändert werden. Verknüpfte Vorgänge und Originalbelege müssen erhalten bleiben. Uhrzeit und Kategorie sind für diesen Vorgang nicht gespeichert. Externe Originalbelege bleiben unverändert.</p></div></details>':'')+
  (action!=='remove'?field('Notiz','notes',b.notes||'','text',notesAllowed?'maxlength="180"':'disabled'):'')+(action==='edit'?'<div class="booking-delete-action"><button type="button" class="danger-link" id="deleteBooking">Buchung löschen</button></div>':''),async values=>{
   assertBookingWritable();if(expectedModel!==JSON.stringify(model))throw Error('Datenstand geändert. Vorschau neu beginnen.');
   const request=action==='edit'?bookingEditRequest(b,values):{ids,action,reason:values.reason,changes:action==='remove'?undefined:{notes:values.notes}};
   const preview=previewBookingChange(model,request),summary=bookingSelectionSummary(model,ids,bookingMatchingIds);
   const effects=preview.effects.map(x=>{
    const position=model.positions.find(p=>p.id===x.positionId),unit=position?.kind==='cash'?x.currency:position?.kind==='fund'?'Anteile':'Stück';
    return '<li>'+esc((position?.name||x.positionId)+' · '+(model.accounts.find(a=>a.id===x.accountId)?.name||x.accountId)+' · '+x.beforeQuantityExact+' → '+x.afterQuantityExact+' '+unit)+'<br>'+esc('Änderung: '+x.deltaExact+' · Einstand in EUR: '+(x.beforeCostBasisExact??'unbekannt')+' → '+(x.afterCostBasisExact??'unbekannt'))+'<br>'+esc('Gebühren: '+(x.feeEUR??'unbekannt')+' → '+(x.afterFeeEUR??'unbekannt')+' EUR · Steuern: '+(x.taxEUR??'unbekannt')+' → '+(x.afterTaxEUR??'unbekannt')+' EUR')+'<br>'+esc('Externe Geldflüsse: '+(x.beforeFlows.map(f=>f.amountExactEUR).join(', ')||'keine')+' → '+(x.afterFlows.map(f=>f.amountExactEUR).join(', ')||'keine'))+'<br>'+esc(x.history)+'</li>';
   }).join('');
   const transactions=ids.map(id=>{
    const old=model.bookings.find(b=>b.id===id),after=preview.candidate?.bookings.find(b=>b.id===id);
    if(!old)return '<li>'+esc(id)+' · Technischer oder nicht mehr vorhandener Vorgang.</li>';
    return '<li><strong>'+esc(TX_TYPES[old.type]||old.type)+'</strong> · '+esc(old.positionName||old.positionId)+'<br>'+esc('ID: '+id)+'<br>'+esc('Datum: '+old.date+' → '+(after?.date||'Rücknahme'))+'<br>'+esc('Betrag / Menge: '+old.quantityExact+' → '+(after?.quantityExact||'Rücknahme'))+'<br>'+esc('Notiz: '+(old.notes||'–')+' → '+(after?.notes||'–'))+'</li>';
   }).join('');
   showDialog('Buchungsänderung prüfen','VORSCHAU',
    '<p>'+ids.length+' ausgewählt · '+summary.hiddenCount+' außerhalb des aktuellen Filters.</p><p>Beleg: '+esc(request.reason)+'</p>'+
    (preview.ready?'<p>Gesamtvermögen in EUR: '+esc(preview.beforeTotalEURExact??'unbekannt')+' → '+esc(preview.afterTotalEURExact??'unbekannt')+'. Historische Renditen werden aus den vorhandenen Belegen neu berechnet; fehlende Werte bleiben unbekannt.</p><ul>'+effects+'</ul><details class="performance-details" id="bookingChangeTransactions"><summary><span>Einzelne Buchungsänderungen ('+ids.length+')</span></summary><div class="performance-details-body"><ul>'+transactions+'</ul></div></details><p>Originalbelege bleiben im Änderungsnachweis erhalten. Gelöschte Importreferenzen bleiben für den automatischen Wiederimport gesperrt. Ihre Sicherungen benötigen eine aktuelle FolioLab-Version. Undo ist in dieser Sitzung bis zur nächsten Portfolioänderung möglich; danach Backup verwenden.</p><label class="selection-check"><input type="checkbox" name="confirmBookingChange" required>Ich bestätige genau diese Änderungen.</label>':blockedReasonsMarkup(preview.blocks.map(x=>({id:x.id,reasons:[x.reason]})),{id:'bookingPreviewBlocked',esc,actionLabel:action==='remove'?'Löschen':'Ändern'})),async consent=>{
     if(!preview.ready)throw Error('Diese Änderung ist gesperrt.');
     assertBookingWritable();await portfolioStore.assertCurrent();assertBookingWritable();
     const {candidate,receipt}=prepareBookingChange(model,request,{expectedModel,confirmed:consent.confirmBookingChange==='on'});
     if(portfolioStore.isIndexedDB)await save(candidate,{resetFilter:false,bookingOperation:{id:uid(),kind:action==='remove'?'delete':'edit',count:ids.length}});
     else await save(candidate);
     bookingChangeReceipt=portfolioStore.isIndexedDB?null:receipt;
     selectedBookingIds=[];bookingSelecting=false;renderBookings();notify('Buchungsänderung gespeichert · Rückgängig');
    },{readOnly:!preview.ready});
   dialogOpener=opener;$('saveDialog').hidden=!preview.ready;return false;
  });if(action==='edit')$('deleteBooking').addEventListener('click',()=>{if(editor?.dirty&&!confirm('Nicht gespeicherte Änderungen verwerfen und die Löschvorschau öffnen?'))return;try{openBookingChange('remove',ids);dialogOpener=opener;}catch(error){notify(error.message,true);}});$('saveDialog').textContent='Vorschau prüfen';if(action!=='remove'&&!notesAllowed){$('saveDialog').hidden=true;$('dialogFields').insertAdjacentHTML('beforeend','<p class="small-help">Bearbeiten ist für diese Buchung gesperrt.</p><details class="performance-details"><summary>Warum ist Bearbeiten gesperrt?</summary><div class="performance-details-body">'+esc(permissions.notes.join(' '))+'</div></details>');}
}
function openBookingUndo(){
 assertBookingWritable();const expected=JSON.stringify(model),receipt=bookingChangeReceipt;
 const active=portfolioStore.bookingUndo;
 const stored=active&&active.kind!=='import'&&!active.target&&!active.bookingId?active:null;
 if(!stored&&!canUndoBookingChange(model,receipt))throw Error('Undo nicht mehr verfügbar.');
 showDialog('Buchungsänderung rückgängig machen','BUCHUNGEN','<p>Den exakten Portfoliozustand vor der letzten Buchungsänderung wiederherstellen?</p><label class="selection-check"><input type="checkbox" name="confirmUndo" required>Wiederherstellung bestätigen.</label>',async v=>{
  if(v.confirmUndo!=='on')throw Error('Bestätigung fehlt.');assertBookingWritable();await portfolioStore.assertCurrent();assertBookingWritable();if(JSON.stringify(model)!==expected)throw Error('Datenstand geändert.');
  if(stored)await save(undefined,{resetFilter:false,undoBookingId:stored.id});
  else await save(prepareBookingUndo(model,receipt),{resetFilter:false});
  bookingChangeReceipt=null;selectedBookingIds=[];bookingSelecting=false;renderBookings();notify('Buchungsänderung rückgängig gemacht.');
 });
}
function linkedBookingsButton(kind,id){
 return '<button type="button" class="btn outline" data-action="linked-object-bookings" data-object-kind="'+kind+'" data-id="'+esc(id)+'">Buchungen und Belege</button>';
}
async function openLinkedObjectBookings(button){
 const {objectKind,id}=button.dataset,sourceModel=model,revision=portfolioStore.revision;
 const verify=async()=>{
  if(loadFailure||saving||busy||otherTabChangedPortfolio)throw Error('Datenstand gerade nicht prüfbar. Bitte erneut öffnen.');
  await portfolioStore.assertCurrent();
  if(model!==sourceModel||portfolioStore.revision!==revision||saving||busy||otherTabChangedPortfolio||loadFailure)
   throw Error('Datenstand geändert. Bitte die Buchungen erneut öffnen.');
 };
 await verify();
 if(!button.isConnected||!button.closest('.page.active')||$('editDialog').open)return;
 const selection=linkedObjectBookings(sourceModel,objectKind,id);
 if(!selection)throw Error('Das Ausgangsobjekt ist nicht mehr eindeutig vorhanden.');
 const {name,rows}=selection,step=25;
 let count=0;
 const append=()=>{
  const list=$('linkedObjectBookingRows'),first=count;
  for(const row of rows.slice(first,first+step)){
   list.insertAdjacentHTML('beforeend',linkedObjectBookingMarkup(row));
   count++;
  }
  $('moreLinkedObjectBookings').hidden=count>=rows.length;
  if(first)list.children[first]?.querySelector('summary').focus();
 };
 showDialog('Buchungen und Belege','ZUORDNUNGEN',
  '<p class="dialog-intro">'+esc(name)+'</p><p class="small-help">'+
  (rows.length?rows.length+' Buchungen mit bestätigtem Positionsbezug im Journal.':'Keine Buchungen mit bestätigtem Positionsbezug im Journal.')+
  '</p><div id="linkedObjectBookingRows"></div><button type="button" class="btn outline" id="moreLinkedObjectBookings" hidden>Weitere Buchungen anzeigen</button>',
  ()=>false,{readOnly:true});
 if(!$('editDialog').open)return;
 dialogOpener=button;
 $('saveDialog').hidden=true;
 $('cancelDialog').textContent=objectKind==='position'?'Zurück zur Position':'Zurück zum Konto';
 append();
 $('moreLinkedObjectBookings').addEventListener('click',async()=>{
  const more=$('moreLinkedObjectBookings');
  more.disabled=true;
  try{await verify();if(more.isConnected&&$('editDialog').open)append();}
  catch(error){if(more.isConnected&&$('editDialog').open){closeDialog();notify(error.message,true);}}
  finally{more.disabled=false;}
 });
}
function accountFactsMarkup(row){
 const facts=['Positionen: '+row.positions+' (davon '+row.archived+' archiviert)',...row.setupFacts,...row.csvFacts,'Geldpositionen: '+row.cash,'Positionen mit Kursprüfbedarf: '+row.quoteReview,'Positionen mit gemeldetem Historienprüfbedarf: '+row.historyReview,'Positionen ohne gespeicherte Eröffnung: '+row.openingAbsent,'Eröffnungen ohne eigenes Datum: '+row.openingUndated,'Käufe/Verkäufe mit unbekannten Nebenkosten: '+row.tradeCostsUnknown,'Buchungen mit Importherkunft: '+row.imported,'Ein-/Auszahlungen ohne interne Transferzuordnung: '+row.unmatchedCashMovements];
 return facts.map(text=>'<li>'+esc(text)+'</li>').join('');
}
function renderAccountEvidence(row,account,expanded){
 if(!row)return '';
 return '<section class="account-evidence-body"><h3>Datenstand</h3><ul>'+accountFactsMarkup(row)+'</ul><p class="small-help">Kein vollständiger Bank- oder Walletabgleich bestätigt. Eröffnungsdatum, historische Kurse, Wechselkurse und Anschaffungswerte müssen für den jeweiligen Zeitraum belegt sein. Importherkunft allein belegt keine vollständige Historie. Nicht zugeordnete Ein-/Auszahlungen können externe Geldflüsse sein.</p><div class="settings-actions"><button type="button" class="btn outline" data-action="view-account" data-id="'+esc(account.id)+'">Positionen prüfen</button>'+linkedBookingsButton('account',account.id)+(row.unmatchedCashMovements?'<button type="button" class="btn outline" data-action="account-transfer-review">Transferzuordnung prüfen</button>':'')+'</div></section>';
}
function providerTypeLabel(provider){
 const key=displayProviderKey(provider);
 if(provider.type==='bank'||provider.type==='wallet')return types[provider.type];
 switch(key){
  case 'flatex':return types.broker;
  case 'ledger':return provider.type==='broker'?types.broker:types.wallet;
  case 'bittr':case 'kraken':case 'bitpanda':return 'Krypto-Börse';
  default:return types[provider.type]||types.other;
 }
}
const watchMaturityDay=bindMaturityDayChange(()=>syncMaturityDates($('moreDates').open));
let checkHint=false,editingCheck,displayedChecks=[],checkSaving=false;
function syncMaturityDates(open){
 if(page!=='more'&&page!=='dashboard'){
  watchMaturityDay(false);
  return;
 }
 const preference=readMaturityPreference(),enabled=preference.lead!==null;
 const today=localToday(),available=!loadFailure&&!otherTabChangedPortfolio;
 const review=available?holdingsReminder(model,today):{enabled:false,due:false};
 const checks=available?readCheckDates(today):[];
 watchMaturityDay(available&&(page==='dashboard'&&(enabled||review.enabled||checks.length>0)||page==='more'&&open));
 // Keep the single dashboard slot. Contract deadlines take precedence.
 const dashboard=available&&page==='dashboard';
 const contract=dashboard&&nextMaturityReminder(model,preference,today);
 checkHint=dashboard&&!contract&&checks.some(row=>row.due&&!row.mark);
 const hint=contract||(checkHint?'Prüftermin offen · Termine öffnen':
  dashboard&&review.due?'Freiwilliger Bestandsabgleich · Termine öffnen':'');
 $('maturityReminderLabel').textContent=hint;
 $('maturityReminder').hidden=!hint;
 if(page!=='more')return;
 const dates=available?renderMaturityDates(model,esc,today,preference):'';
 const showPreference=available&&(Boolean(dates)||enabled);
 const showReview=available&&(model.positions.length>0||review.enabled);
 $('moreDates').hidden=!showPreference&&!showReview&&!checks.length&&$('datesBackup').hidden&&!open;
 $('holdingsPreference').hidden=!showReview;
 $('holdingsFrequency').value=review.enabled?'monthly':'';
 $('holdingsActions').hidden=!review.due;
 const evidence=review.latest?'Jüngster bestätigter Bestandsnachweis vom '+calendarDateLabel(review.latest)+'.':
  'Kein datierter Bestandsnachweis. Die Frist beginnt beim Einschalten.';
 $('holdingsStatus').textContent=review.next?evidence+' '+(review.due?'Du kannst jetzt abgleichen.':'Nächster Hinweis ab '+calendarDateLabel(review.next)+'.'):'';

 $('maturityHelp').hidden=$('maturityPreference').hidden=!showPreference;
 $('maturityLead').value=preference.lead??'';
 const focused=document.activeElement?.closest('[data-reminder-key]')?.dataset.reminderKey;
 const checkAction=$('checkDates').contains(document.activeElement)&&document.activeElement.dataset.remind;
 $('maturityDates').innerHTML=dates||(available&&!enabled?'':empty(!available?'Termine derzeit nicht verfügbar.':'Keine Festgeld-Fälligkeiten hinterlegt.'));
 $('checkPreference').hidden=!available;
 displayedChecks=checks;
 $('checkDates').innerHTML=renderCheckDates(checks,esc,today);
 if(focused){
  const group=[...$('moreDates').querySelectorAll('[data-reminder-key]')].find(el=>el.dataset.reminderKey===focused);
  if(checkAction&&available){
   (group?.querySelector('[data-remind="'+checkAction+'"]')||group?.querySelector('button')||$('checkTitle')).focus();
  }else (group?.querySelector('button')||$('pageTitle')).focus({preventScroll:true});
 }
}
$('maturityReminder').addEventListener('click',()=>{
 const focusChecks=checkHint;
 go('more',{section:'#moreDates'});
 if(focusChecks){
  $('checkTitle').focus({preventScroll:true});
  $('checkTitle').scrollIntoView({block:'center'});
 }
});
$('checkKind').innerHTML=options([['','Bitte wählen'],...Object.entries(checkKinds)],'');
function showCheckForm(row){
 editingCheck=row;
 $('checkError').hidden=true;
 $('checkForm').hidden=false;
 $('checkAdd').hidden=true;
 $('checkRemove').hidden=!row;
 $('checkFormTitle').textContent=row?row.label+' ändern':'Prüftermin hinzufügen';
 $('checkKind').value=row?.kind||'';
 $('checkDay').value=row?.date||'';
 $('checkKind').focus();
}
function closeCheckForm(){
 editingCheck=undefined;
 $('checkForm').reset();
 $('checkForm').hidden=true;
 $('checkAdd').hidden=false;
 $('checkAdd').focus();
}
async function updateCheckDate(action,change){
 if(loadFailure||otherTabChangedPortfolio||checkSaving)return;
 checkSaving=true;
 const formAction=['add','edit','remove'].includes(action);
 const formFocus=formAction&&$('checkForm').contains(document.activeElement)?document.activeElement:null;
 const reject=message=>{
  if(formAction){
   $('checkError').textContent=message;
   $('checkError').hidden=false;
  }else notify(message,true);
 };
 if(formAction){
  $('checkForm').inert=true;
  $('checkError').hidden=true;
 }
 try{
  if(!navigator.locks)return reject('Prüftermin nicht gespeichert. Sicheres Speichern benötigt Web Locks.');
  // Never queue competing edits of the same localStorage array. A second renderer's
  // local cache can still lag when a queued lock is handed over. Keep its draft.
  const saved=await navigator.locks.request(CHECK_DATES_KEY,{ifAvailable:true},lock=>
   lock&&portfolioStore.withLocalLock(()=>
    !loadFailure&&!otherTabChangedPortfolio&&saveCheckDateLocked(action,change)));
  if(saved===null)reject('Prüftermin nicht gespeichert. Ein anderer Tab speichert gerade. Bitte erneut versuchen.');
  else if(!saved)reject('Prüftermin nicht gespeichert. Der Eintrag hat sich geändert. Bitte erneut prüfen.');
  else if(formAction)closeCheckForm();
 }catch{reject('Prüftermin konnte in diesem Browser nicht gespeichert werden.');}
 finally{
  checkSaving=false;
  $('checkForm').inert=false;
  syncMaturityDates($('moreDates').open);
  if(formFocus&&!$('checkError').hidden&&document.activeElement===document.body)formFocus.focus();
 }
}
$('checkAdd').addEventListener('click',()=>showCheckForm());
$('checkCancel').addEventListener('click',closeCheckForm);
$('checkRemove').addEventListener('click',()=>updateCheckDate('remove',{key:editingCheck?.key,previous:editingCheck}));
$('checkForm').addEventListener('submit',event=>{
 event.preventDefault();
 updateCheckDate(editingCheck?'edit':'add',{key:editingCheck?.key||uid(),previous:editingCheck,
  kind:$('checkKind').value,date:$('checkDay').value});
});
$('checkDates').addEventListener('click',event=>{
 const button=event.target.closest('[data-remind]');
 if(!button||loadFailure||otherTabChangedPortfolio||checkSaving)return;
 const key=button.closest('[data-reminder-key]').dataset.reminderKey;
 const previous=displayedChecks.find(row=>row.key===key);
 if(button.dataset.remind==='edit'){
  if(previous)showCheckForm(previous);
 }else updateCheckDate(button.dataset.remind,{key,previous});
});
function updateHoldingsReminder(action){
 try{
  if(!loadFailure&&!otherTabChangedPortfolio)saveHoldingsReminder(action);
 }catch{notify('Erinnerung konnte in diesem Browser nicht gespeichert werden.',true);}
 syncMaturityDates(true);
 if(action==='skip'&&$('holdingsActions').hidden)$('holdingsFrequency').focus({preventScroll:true});
}
$('holdingsFrequency').addEventListener('change',event=>updateHoldingsReminder(event.target.value==='monthly'?'on':'off'));
$('holdingsSkip').addEventListener('click',()=>updateHoldingsReminder('skip'));
function updateMaturityPreference(button){
 const lead=$('maturityLead').value;
 try{
  if(!loadFailure&&!otherTabChangedPortfolio){
   saveMaturityPreference(model,lead===''?null:Number(lead),button?.closest('[data-reminder-key]').dataset.reminderKey,button?.dataset.remind);
  }
 }catch{notify('Erinnerung konnte in diesem Browser nicht gespeichert werden.',true);}
 syncMaturityDates(true);
}
$('maturityLead').addEventListener('change',()=>updateMaturityPreference());
$('maturityDates').addEventListener('click',event=>{
 const button=event.target.closest('[data-remind]');
 if(button)updateMaturityPreference(button);
});
const walletNativeCoins=new Map([
 ['btc',{coinId:'bitcoin',symbol:'BTC'}],['sol',{coinId:'solana',symbol:'SOL'}],
 ['xrp',{coinId:'ripple',symbol:'XRP'}],['1',{coinId:'ethereum',symbol:'ETH'}]
]);
function walletSourceIdentity(p){
 const wallet=p.wallet;
 if(wallet?.enabled){
  const chain=wallet.chain;
  const network=NETWORKS.find(n=>n.id===String(wallet.chainId??chain))?.name;
  return {chain,network:wallet.chainId?(network||'EVM')+' · '+chain+' '+wallet.chainId:network||chain};
 }
 // A network alone cannot distinguish native SOL from an SPL token, for example.
 const network=p.notes?.match(/^Netzwerk: ([^·]+)/)?.[1].trim()||'';
 const native=NETWORKS.find(n=>n.name.toLowerCase()===network.toLowerCase());
 const confirmed=native&&p.coinId&&walletNativeCoins.get(native.id)?.coinId===p.coinId;
 const chain=confirmed?(native.id==='1'?'evm':native.id):'';
 return {network,chain};
}
function walletBoundPositions(){
 const bound=new Set((model.holdingObservations||[]).map(row=>row.positionId));
 for(const row of model.openingPositions)if(row.setupObservation)bound.add(row.positionId);
 for(const entry of model.journalEntries){
  if(entry.opening||entry.transferGroupId||entry.sonicPrincipal||entry.avaxPrincipal||
     entry.krakenBitcoinBridge||entry.krakenSolanaBridge||entry.krakenEthereumBridge||entry.krakenWithdrawal)
   for(const post of entry.postings)bound.add(post.positionId);
 }
 return bound;
}
// Bindings stay out of the economic model. Only position IDs are needed
// for the source list. Read the actual binding again inside the editor.
let walletSourceState;
async function walletIDs(){
 const revision=portfolioStore.revision;
 if(!portfolioStore.isIndexedDB||portfolioStore.pristine)return new Set();
 if(walletSourceState?.revision===revision)return walletSourceState.ids;
 const record=await readPortfolioRecord(portfolioStore.db);
 if(record?.revision!==revision||portfolioStore.revision!==revision)throw Error('Datenstand geändert. Bitte neu laden.');
 const ids=new Set(record.walletLinks?.map(link=>link.positionId));
 walletSourceState={revision,ids};
 return ids;
}
// Only propose fixed identities for the local address dialog. The full link
// (including the entered address) must still pass validateWalletLinks.
function localWalletBinding(p,network,sonicCount){
 const native=NETWORKS.find(n=>n.name.toLowerCase()===network);
 const coin=walletNativeCoins.get(native?.id);
 if(coin&&coin.symbol===p.symbol&&(p.coinId===''||p.coinId===coin.coinId))
  return native.id==='1'?{chain:'evm',chainId:1}:{chain:native.id};
 if(!['STETH','LINK','S'].includes(p.symbol))return;
 const ref=registryCoin(p);
 if(!ref||p.coinId&&p.name.toUpperCase()!==p.symbol&&!registryCoin({...p,coinId:''}))return;
 if(p.symbol==='S'){
  if(sonicCount===1&&ref.chain==='sonic'&&['sonic','sonic mainnet'].includes(network)&&p.economicRole==='standard')
   return {chain:'evm',chainId:146,freeNative:true};
  return;
 }
 if(network!=='ethereum'||ref.chain!==network||
    p.economicRole!=='standard'&&!(p.symbol==='STETH'&&p.economicRole==='liquid-staking'))return;
 const contract=p.symbol==='STETH'?ref.contract:LINK_CONTRACT;
 if(contract)return {chain:'erc20',chainId:1,contract,decimals:18};
}
function walletSourceChoices(ids){
 const bound=walletBoundPositions(),unique=new Map(),counts=new Map();
 const accounts=new Map(model.accounts.map(a=>[a.id,a]));
 const instruments=new Map(),sonicCounts=new Map();
 for(const p of model.positions){
  if(p.kind==='crypto'&&p.symbol==='S')sonicCounts.set(p.accountId,(sonicCounts.get(p.accountId)||0)+1);
  const instrument=holdingInstrument(p,accounts.get(p.accountId));
  if(!instrument)continue;
  instruments.set(p.id,instrument);
  const key=JSON.stringify([p.accountId,instrument]);
  counts.set(key,(counts.get(key)||0)+1);
 }
 for(const p of model.positions){
  if(p.kind!=='crypto'||p.archived||p.quantity<0)continue;
  const {network,chain}=walletSourceIdentity(p);
  const local=bound.has(p.id)||ids.has(p.id);
  const account=[model.providers.find(provider=>provider.id===p.providerId)?.name,accounts.get(p.accountId)?.name].filter(Boolean).join(' · ');
  const symbol=local&&p.symbol==='STETH'?'stETH':p.symbol;
  const asset=[local&&(p.name===network||p.name===p.symbol||p.name===symbol)?'':p.name,symbol].filter(Boolean).join(' · ');
  const label=[account,asset,network].filter(Boolean).join(' · ');
  const key=label.normalize().replace(/\s+/g,' ').toLowerCase();
  if(unique.has(key)){unique.set(key,null);continue;}
  // Keep the existing position editor for its original cases. A dated
  // position cannot be converted to balance management by that editor.
  if(!local){
   unique.set(key,{p,label,chain});
   continue;
  }
  const instrument=instruments.get(p.id),name=network.toLowerCase();
  const binding=instrument&&!p.wallet&&localWalletBinding(p,name,sonicCounts.get(p.accountId));
  if(!binding||counts.get(JSON.stringify([p.accountId,instrument]))!==1){
   unique.set(key,null);
   continue;
  }
  const target={positionId:p.id,accountId:p.accountId,providerId:p.providerId,coinId:p.coinId,network:name,instrument,...binding};
  unique.set(key,{p,label,account,asset,target});
 }
 return [...unique.values()];
}
let walletRender=0;
async function renderWalletSources(){
 const generation=++walletRender,host=$('walletSourceActions'),section=$('walletSources');
 if(!model.positions.some(p=>p.kind==='crypto'&&!p.archived)){
  section.hidden=true;host.replaceChildren();return;
 }
 try{
  const ids=await walletIDs();
  if(generation!==walletRender)return;
  const choices=walletSourceChoices(ids),focused=document.activeElement?.dataset.walletPosition;
  section.hidden=!choices.length;
  host.innerHTML=choices.filter(Boolean).map(({p,label,target})=>{
   const status=target?(ids.has(p.id)?'Adresse hinterlegt · Verwalten':'Adresse hinterlegen'):
    p.wallet?.enabled?'verknüpft':'nicht verknüpft';
   return '<button type="button" class="btn outline" aria-haspopup="dialog" aria-controls="editDialog" data-wallet-position="'+esc(p.id)+'"'+
    (target?' data-local-wallet><span>'+esc(label)+'</span><strong>'+status+'</strong>': '>'+esc(label)+' · '+status)+'</button>';
  }).join('');
  if(choices.includes(null))host.insertAdjacentHTML('beforeend','<p class="small-help">Nicht eindeutige oder nicht unterstützte Positionen stehen hier nicht zur Auswahl.</p>');
  if(focused)focusWalletSource(focused);
 }catch{
  if(generation!==walletRender)return;
  section.hidden=false;host.textContent='Verbindungen konnten nicht gelesen werden. Bitte neu laden.';
 }
}

async function openWalletLink({p,account,asset,target}){
 const {chain,chainId,contract,decimals,freeNative}=target;
 const revision=portfolioStore.revision,owner=model;
 const fresh=()=>bookingWritable()&&model===owner&&portfolioStore.revision===revision&&page==='more';
 const title=freeNative?'Sonic Mainnet · Chain-ID 146':chainId===1?'Ethereum Mainnet · Chain-ID 1':
  chain==='xrp'?'XRP Ledger · Classic':chain==='sol'?'Solana':'Bitcoin Mainnet';
 const intro='<div class="wallet-target"><strong>'+esc(account)+'</strong><span>'+esc(asset)+' · '+title+'</span>'+
  (freeNative?'<span>Nur freies, natives S ohne Delegation</span>':'')+'</div>'+
  (contract?'<div class="wallet-value">ERC-20 · '+decimals+' Dezimalstellen<br>Vertragsadresse<code>'+esc(contract)+'</code></div>':'');
 const addressLabel=contract?'Öffentliche Wallet-Adresse':'Öffentliche Adresse';
 const confirmation=contract?'Ich habe die Vertragsadresse geprüft und ordne die öffentliche Adresse heute dieser Token-Position zu.':
  freeNative?'Ich ordne die öffentliche Adresse heute dieser Position zu. Das native S ist frei verfügbar und nicht delegiert.':'';
 const privacy='<p class="small-help">Nur lokal, ohne Online-Prüfung oder Abruf. Bestand und Buchungen bleiben gleich. Nur verschlüsselte Backups enthalten die Verbindung. Im Klartextexport fehlt sie.</p>';
 const fields=$('dialogFields'),button=$('saveDialog');
 let expectedLink,review,links,data;
 showDialog('Wallet-Adresse','', '<p role="status">Verbindung wird gelesen …</p>',submit);
 const session=editor;
 session.walletLink=true;
 session.submitBlocked=true;button.disabled=true;button.hidden=true;
 const active=()=>editor===session&&$('editDialog').open;
 function draw(html,action){
  $('dialogTitle').textContent=review?(review.link?'Zuordnung bestätigen':'Verbindung trennen?'):'Wallet-Adresse';
  fields.innerHTML='<div class="wallet-link">'+intro+html+(review?'':privacy)+'</div>';
  // In short landscape layouts the dialog itself scrolls instead of its body.
  $('editDialog').scrollTop=0;
  fields.scrollTop=0;
  $('dialogError').classList.add('hidden');
  session.submitBlocked=!action;
  button.hidden=!action;button.disabled=!action||editorSubmitting;
  button.textContent=action||'';
  $('dialogTitle').focus({preventScroll:true});
 }
 function describe(link){
  const script=link.addressType==='auto'?'Adressart offen':HD_ADDRESS_TYPES.find(([id])=>id===link.addressType)?.[1];
  const type=link.chain==='btc-hd'?'Account-Key · '+script:addressLabel;
  return '<div class="wallet-value">'+esc(type)+'<code>'+esc(link.address)+'</code></div>';
 }
 function form(address=''){
  review=null;
  draw((expectedLink?'<div><strong>Adresse hinterlegt</strong>'+describe(expectedLink)+'</div>':'')+
   '<label class="field"><span>'+(expectedLink?(contract?'Neue öffentliche Wallet-Adresse':'Neue öffentliche Adresse'):addressLabel)+
   (chain==='btc'?' oder Account-Key':'')+'</span><input id="localWalletAddress" autocomplete="off" spellcheck="false" autocapitalize="none" required aria-describedby="localWalletHelp"></label>'+
   '<p id="localWalletHelp" class="small-help">'+(chain==='btc'?'Einzeladresse oder öffentlicher xpub, ypub oder zpub. Ein Account-Key macht alle zugehörigen Adressen sichtbar. ':'')+
   'Niemals private Schlüssel oder Wiederherstellungswörter eingeben.</p>'+
   (expectedLink?'<button class="btn outline" type="button" id="disconnectWallet">Verbindung trennen</button>':''),'Zuordnung prüfen');
  $('localWalletAddress').value=address;
  $('localWalletAddress').focus();
  $('disconnectWallet')?.addEventListener('click',()=>{if(!editorSubmitting)confirmLink(null);});
 }
 function confirmLink(link,first=''){
  const action=!link?'disconnect':expectedLink?'replace':'add';
  const warnOlder=!links.length||confirmation&&!links.some(l=>l.contract||l.freeNative);
  review={action,link,expectedLink,expectedRevision:revision};
  draw((expectedLink?'<div><strong>Bisher</strong>'+describe(expectedLink)+'</div>':'')+
   (link?'<div><strong>'+ (expectedLink?'Neu':'Zuordnung')+'</strong>'+describe(link)+'</div>':
    '<p>Nur die Verbindung wird entfernt. Bestand, Buchungen und frühere Backups bleiben unverändert.</p>')+
   (first?'<div class="wallet-value">Erste Empfangsadresse (0/0)<code>'+esc(first)+'</code></div>':'')+
   (link?privacy:'')+
   (link&&warnOlder?'<p class="small-help">Ältere App-Versionen können das geschützte Portfolio eventuell nicht mehr öffnen.</p>':'')+
   '<label class="checkbox-line"><input id="confirmWalletLink" type="checkbox" required> '+(link?
    confirmation||(first?'Ich habe Konto, Anlage, Adressart und erste Empfangsadresse geprüft.':'Konto, Anlage und Adresse stimmen überein.'):
    'Ich möchte diese Verbindung trennen.')+'</label><button type="button" class="btn light" id="backWalletLink">Zurück</button>',
    !link?'Trennen':expectedLink?'Adresse ersetzen':'Adresse hinterlegen');
  $('backWalletLink').onclick=()=>{if(!editorSubmitting)form(link?.address);};
 }
 async function submit(){
  if(!active()||!fresh()||session.submitBlocked)throw Error('Datenstand geändert. Bitte neu laden.');
  if(review){
   if(!$('confirmWalletLink').checked)throw Error('Bitte die Zuordnung bestätigen.');
   await save(undefined,{resetFilter:false,walletChange:{...review,confirmed:true}});
   notify(review.link?'Adresse hinterlegt. Kein Bestand abgerufen.':'Wallet-Verbindung getrennt. Bestand unverändert.');
   return true;
  }
  const input=$('localWalletAddress'),value=input.value.trim();
  const kind=chain==='btc'&&/^[xyz]pub/.test(value)?'btc-hd':chain;
  const address=validateAddress(chainId??kind,value);
  const link={...target,chain:kind,address};
  let first='';
  if(kind==='btc-hd'){
   // xpub does not identify a script. Require a match to the wallet's
   // first external address. No network lookup or automatic fallback.
   const formats=HD_ADDRESS_TYPES.slice(1).filter(([id])=>address.startsWith('xpub')||
    id===(address.startsWith('ypub')?'p2sh-p2wpkh':'p2wpkh'));
   const matches=await Promise.all(formats.map(async ([id,name])=>({id,name,first:await deriveBitcoinAddress(address,0,0,id)})));
   if(!active()||!fresh()||input.value.trim()!==address)throw Error('Eingabe geändert. Bitte erneut prüfen.');
   let match=matches[0];
   if(matches.length>1){
    if(!$('walletScripts')){
     input.closest('label').insertAdjacentHTML('afterend','<fieldset id="walletScripts"><legend>Welche erste Empfangsadresse (0/0) zeigt deine Wallet?</legend>'+
      matches.map(m=>'<label><input type="radio" required name="scriptType" value="'+m.id+'"><span>'+esc(m.name)+'<code>'+esc(m.first)+'</code></span></label>').join('')+
      '<small>Ein xpub allein belegt keinen Adresstyp. Wenn keine Adresse passt, bitte abbrechen.</small></fieldset>');
     input.oninput=()=>$('walletScripts')?.remove();
     $('walletScripts').querySelector('input').focus();
     return false;
    }
    match=matches.find(m=>m.id===$('walletScripts').querySelector(':checked')?.value);
    if(!match)throw Error('Bitte die passende Empfangsadresse auswählen.');
   }
   link.addressType=match.id;first=match.first;
  }
  if(expectedLink&&expectedLink.addressType===link.addressType&&
     normalizeWalletIdentifier(expectedLink.address,chain)===normalizeWalletIdentifier(address,chain))
   throw Error('Diese Adresse ist bereits hinterlegt.');
  validateWalletLinks(owner,[...links.filter(l=>l.positionId!==p.id),link]);
  try{rejectConnectionCopies(data,[link],{nested:true});}
  catch{throw Error('Diese Adresse lässt sich nicht sicher von den gespeicherten Angaben trennen.');}
  confirmLink(link,first);
  return false;
 }
 try{
  if(!portfolioStore.isIndexedDB)throw Error('Bitte zuerst unter „Mehr“ den transaktionalen Speicher aktivieren.');
  const record=await readPortfolioRecord(portfolioStore.db);
  if(!active())return;
  if(!fresh()||record?.revision!==revision)throw Error('Datenstand geändert. Bitte neu laden.');
  data=[JSON.parse(record.raw),record.settings];
  links=record.walletLinks||[];
  expectedLink=links.find(l=>l.positionId===p.id);
  form();
 }catch(error){
  if(active())draw('<p role="alert">'+esc(error.message)+'</p>');
 }
}
function focusWalletSource(id){
 const button=[...$('walletSourceActions').children].find(el=>el.dataset.walletPosition===id);
 if(button)button.focus({preventScroll:true});
}
function walletBalanceSummary(positions,now){
 // Only a recorded balance observation dates a wallet. A quote or edit also changes updatedAt.
 const networks=new Map();
 const aliases={'btc-hd':'btc',spl:'sol','sol-stake':'sol','sonic-stake':'146','xrp-token':'xrp',
  'cosmos-stake':'cosmos','cosmos-unbonding':'cosmos','near-locked':'near'};
 for(const {wallet,balanceObservedAt} of positions){
  if(!wallet?.enabled)continue;
  const chain=wallet.chain;
  const id=wallet.chainId??aliases[chain]??chain;
  const name=NETWORKS.find(n=>n.id===String(id))?.name||'Unbekanntes Netzwerk';
  const dates=networks.get(name)||[];
  dates.push(Date.parse(balanceObservedAt)<=now?quoteDateLabel(balanceObservedAt):'');
  networks.set(name,dates);
 }
 return [...networks].map(([name,dates])=>name+' · '+evidenceDates(dates)).join('\n')||'Nicht eingerichtet';
}
function renderDataStatus(){
 const now=Date.now(),rows=accountEvidenceRows(valuationView(),now);
 const summary=accountEvidenceSummary(rows);
 $('statusHoldings').textContent=summary.holdings;
 $('statusQuotes').textContent=summary.quotes;
 $('statusHistory').textContent=summary.history+' · Verlauf → Datenabdeckung';
 $('statusWallets').textContent=walletBalanceSummary(model.positions,now);
 return new Map(rows.map(row=>[row.accountId,row]));
}
function renderSettings(){
 void renderWalletSources();
 updateConnectionTiles();
 renderHistoricalPriceCSVTools();
 renderMarketSupply();
 if(legacyAuditPerformed)renderLegacyQuoteAudit();
 const settings=$('providerSettings');
 const evidence=renderDataStatus();
 const expandedAccounts=new Set([...settings.querySelectorAll('details[open][data-account-evidence]')].map(x=>x.dataset.accountEvidence));
 const expanded=new Set([...settings.querySelectorAll('details[open][data-provider-settings]')].map(x=>x.dataset.providerSettings));
 settings.innerHTML=model.providers.length?model.providers.map(p=>{
  const accounts=model.accounts.filter(a=>a.providerId===p.id);
  const children=accounts.map(a=>'<details class="account-entry account-evidence advanced-apis" data-account-evidence="'+esc(a.id)+'"'+(expandedAccounts.has(a.id)?' open':'')+'><summary><span class="settings-glyph'+(a.type==='wallet'?' wallet-glyph':'')+'" aria-hidden="true">'+svg(a.type==='wallet'?'wallet':a.type==='securities'?'asset-etf':'bank',17)+'</span><span><strong>'+esc(a.name)+'</strong> <small>'+esc([accountTypes[a.type],['checking','savings'].includes(a.type)?a.currency:null].map(v=>v?.trim()).filter(Boolean).join(' · '))+'</small>'+cashTermsAccountHint(a,esc)+'</span></summary>'+
   '<div class="settings-actions account-own-actions"><button type="button" class="row-btn" data-action="edit-account" data-id="'+esc(a.id)+'" aria-label="Konto bearbeiten">'+svg('pencil',15)+'</button>'+
   '<button type="button" class="row-btn" data-action="delete-account" data-id="'+esc(a.id)+'" aria-label="Konto löschen">'+svg('trash',15)+'</button>'+manualHoldingsAction(a)+'</div>'+renderAccountEvidence(evidence.get(a.id),a,true)+'</details>').join('');
  return '<div class="setting-provider provider-settings-row">'+
   '<details class="provider-settings-group" data-provider-settings="'+esc(p.id)+'"'+(expanded.has(p.id)?' open':'')+'>'+
   '<summary><span class="settings-glyph" aria-hidden="true">'+svg(p.type==='wallet'?'wallet':p.type==='broker'?'asset-etf':'bank',17)+'</span><strong>'+esc(p.name)+'</strong><small>'+esc(providerTypeLabel(p))+' · '+accounts.length+(accounts.length===1?' Konto':' Konten')+'</small></summary>'+
   '<div class="provider-settings-accounts">'+(children||'<p class="small-help">Noch keine Konten.</p>')+'</div>'+
   '<div class="provider-footer"><button type="button" class="btn outline selection-danger provider-delete-action" data-action="delete-provider" data-id="'+esc(p.id)+'">'+svg('trash',16)+' Anbieter löschen</button></div></details>'+
   '<div class="settings-provider-actions"><button class="row-btn" data-action="edit-provider" data-id="'+esc(p.id)+'" title="Anbieter bearbeiten" aria-label="Anbieter bearbeiten">'+svg('pencil',15)+'</button></div></div>';
 }).join(''):'<article id="accountSetupIntro" class="portfolio-start-card" aria-labelledby="accountSetupTitle">'+
  '<h2 id="accountSetupTitle">Mit Konten &amp; Anbietern starten</h2>'+
  '<p>Beim Erfassen einer Position oder beim Import erkannter CSV-Dateien kann FolioLab die passenden Anbieter und Konten automatisch anlegen.</p>'+manualHoldingsAction()+'<ul>'+
  '<li>'+svg('bank',18)+'<div><strong>Broker &amp; Banken</strong><span>Ordne Depots, Giro- und Sparkonten deinem Anbieter zu.</span></div></li>'+
  '<li>'+svg('wallet',18)+'<div><strong>Krypto-Börsen &amp; Wallets</strong><span>Erfasse Bestände nach Börse oder Wallet getrennt.</span></div></li>'+
  '<li>'+svg('network',18)+'<div><strong>Getrennte Bestände &amp; Verrechnungskonten</strong><span>Führe Wertpapiere und verfügbares Guthaben auf eigenen Konten.</span></div></li></ul></article>';
 const accountStart=$('accountSetupIntro');
 if(accountStart)accountStart.querySelector('p').after(accountCommands);
 else accountActionsHome.append(accountCommands);
 $('addProvider').hidden=Boolean(accountStart);
 $('addAccount').textContent=accountStart?'+ Konto oder Depot einrichten':'+ Konto';
 $('accountActions').classList.toggle('toolbar-buttons',Boolean(accountStart));
 renderRefreshFrequency();
 if(document.activeElement!==$('solanaRpc'))$('solanaRpc').value=model.settings.solanaRpc||'';
 const reminder=$('backupReminder');let last=0;
 try{last=Date.parse(localStorage.getItem('foliolab-open-last-backup-at')||'')||0;}catch{}
 reminder.classList.toggle('hidden',!(backupCounter()>=15&&Date.now()-last>30*864e5));
 renderBackupStatus();
 void portfolioStore.historyOriginal().catch(()=>null).then(data=>{
  const options=$('historyRecoveryOptions');
  options.hidden=typeof data!=='string'||!data.length;
  if(options.hidden)options.open=false;
 });
}
function renderLegacyQuoteAudit(){
 const status=$('legacyQuoteAuditStatus'),results=$('legacyQuoteAuditResults');
 if(!legacyAuditPerformed||!status||!results)return;
 const issues=legacyQuoteDiscrepancies(model);
 status.textContent=issues.length
  ?issues.length+' Position'+(issues.length===1?' enthält':'en enthalten')+' abweichende gespeicherte Kurswerte. Es wurde nichts geändert.'
  :'Keine Abweichung zwischen Anzeige- und Exaktkursen gefunden. Historische Renditen wurden nicht neu berechnet.';
 results.innerHTML=issues.map(issue=>{
  const p=model.positions.find(x=>x.id===issue.id);
  const rows=issue.fields.map(field=>{
   const price=field==='price',label=price?'Kurs':'EUR-Wechselkurs';
   const display=price?issue.displayPrice:issue.displayFx,precise=price?issue.exactPrice:issue.exactFx;
   return '<div class="legacy-quote-values">'+esc(label)+': Anzeige '+esc(String(display))+' · genaue Bewertung '+esc(String(precise))+'</div>';
  }).join('');
  const actions=issue.fields.map(field=>{
   if(field==='price'&&!issue.hasQuoteSource)
    return '<span class="small-help">Für diesen Kurs ist kein bestätigter automatischer Anbieter konfiguriert. Bitte die Position und externe Belege manuell prüfen.</span>';
   return '<button type="button" class="btn outline" data-audit-fix="'+esc(field)+'" data-id="'+esc(issue.id)+'">'+
    (field==='price'?'Aktuellen Anbieterkurs prüfen':'Aktuellen Wechselkurs prüfen')+'</button>';
  }).join('');
  return '<div class="legacy-quote-item"><strong>'+esc(issue.name||'Position')+
   (p?.symbol?' · '+esc(p.symbol):'')+'</strong>'+rows+
   '<div class="legacy-quote-actions">'+actions+'</div></div>';
 }).join('');
}
async function confirmLegacyQuoteRepair(positionId,field,button){
 const p=model.positions.find(x=>x.id===positionId);
 if(!p||!legacyQuoteDiscrepancies({positions:[p]})[0]?.fields.includes(field))
  return notify('Diese gespeicherte Kursabweichung besteht nicht mehr.',true);
 button.disabled=true;
 try{
  let value,source,date;
  if(field==='price'){
   if(['etf','fund','stock'].includes(p.kind)){
    const q=await fetchSecurityQuote(p,model.settings);
    value=q.price;source=q.source;date=q.asOf;
   }else if(p.kind==='crypto'&&p.coinId){
    const quotes=await cryptoPrices([p.coinId],model.settings.coinGeckoKey);
    const q=quotes[p.coinId],freshness=coinQuoteFreshness(q);
    if(!freshness.ok||!freshness.dated)throw Error('CoinGecko hat keinen ausreichend aktuellen datierten Kurs geliefert.');
    value=q.eur;source='CoinGecko';date=new Date(Number(q.last_updated_at)*1000).toISOString().slice(0,10);
   }else throw Error('Für diese Position fehlt eine verifizierbare Kursquelle.');
  }else{
   if(p.currency==='EUR')throw Error('EUR benötigt keinen Wechselkurs.');
   const q=await exchangeRateQuote(p.currency,'');
   value=q.rate;source=q.source;date=q.date;
  }
  const checked=verifiedCurrentQuote(value,{source,date});
  const old=field==='price'?p.priceExact:p.fxRateExact;
  const label=field==='price'?'Kurs '+p.currency:'Wechselkurs '+p.currency+'/EUR';
  if(!confirm('Korrektur für „'+p.name+'“ bestätigen?\n'+label+': bisher exakt '+old+
   ' · neuer Anbieterwert '+checked.exactValue+'\nQuelle: '+checked.source+' · Kursdatum: '+checked.date+
   '\n\nZuerst wird ein Backup der ursprünglichen Daten heruntergeladen. Historische Buchungen bleiben unverändert.'))return;
  await downloadBackup();
  applyVerifiedQuoteRepair(model,p.id,field,checked,{confirmed:true});
  await save();
  renderLegacyQuoteAudit();
  notify('Aktueller Kurs aus '+checked.source+' übernommen. Historische Daten unverändert.');
 }catch(error){notify('Kursprüfung: '+String(error.message||error).slice(0,180),true);}
 finally{button.disabled=false;}
}
function syncBackupHeaderAction(){
 $('headBackup').hidden=$('systemBackupStrip').hidden;
}
function renderBackupStatus(storageState=$('systemHeader').dataset.storage,{summaryOnly=false}={}){
 const element=$('backupStatus');
 if(!element)return;
 let value='';
 try{value=localStorage.getItem('foliolab-open-last-backup-at')||'';}catch{}
 const date=new Date(value);
 const remote=window.FolioDriveBackup?.getStatus?.()||{};
 const driveBackupAt=Date.parse(remote.lastBackupAt)||0;
 const localBackupAt=date.getTime()||0;
 const latest=Math.max(driveBackupAt,localBackupAt);
 const changes=backupCounter();
 const hasPortfolioEntries=Boolean(model.providers.length||model.accounts.length||model.positions.length||
  model.bookings.length||model.journalEntries.length);
 const hasLocalData=hasPortfolioEntries;
 const failedUpload=remote.configured&&remote.lastBackupFailed;
 const due=changes||(failedUpload&&driveBackupAt===latest);
 const state=hasLocalData?(latest?(due?'due':'saved'):'open'):'empty';
 const system=$('systemHeader');
 system.dataset.storage=storageState;
 system.dataset.backup=state;
 const storageLabel={saved:hasLocalData?'Lokale Daten aktiv':'Noch keine lokalen Portfoliodaten',saving:'Speichert lokal',warning:'Speicher prüfen',error:'Speicherfehler',conflict:'Speicherkonflikt'}[storageState]||'Speicher wird geprüft';
 const storageTone=storageState==='saved'&&hasLocalData?'ok':['error','warning','conflict'].includes(storageState)?'open':'idle';
 const backupLabel=state!=='saved'?(failedUpload?'Backup-Fehler':'Backup offen'):driveBackupAt===latest?'Backup gesichert':'Backup erstellt';
 const localBackupLabel=!hasLocalData?'Keine lokalen Portfoliodaten':localBackupAt?'Zum Download erstellt am '+date.toLocaleDateString('de-AT'):'Noch kein lokales Backup erstellt';
 const connected=remote.connected&&remote.ready&&remote.vaultConfigured&&!remote.error&&!remote.offline;
 const driveSaved=connected&&driveBackupAt>0&&driveBackupAt===latest&&!remote.due&&state==='saved';
 const driveLabel=remote.configured===false?'Nicht eingerichtet':failedUpload?'Sicherung fehlgeschlagen':
  driveSaved?'Verbunden und aktuell gesichert':connected?'Verbunden · '+(driveBackupAt?'Sicherung prüfen':'Noch keine Drive-Sicherung'):
  remote.error?'Drive-Status prüfen':remote.offline?'Offline':remote.connected?'Ordner oder Backup-Passwort prüfen':'Nicht verbunden';
 const stations=[
  ['headLocalStorage','Lokal',storageLabel,storageTone],
  ['headLocalBackup',backupLabel,localBackupLabel,localBackupAt?'ok':'open'],
  ['headDriveStorage','Drive',driveLabel,failedUpload?'open':connected?'ok':'idle']
 ];
 for(const [id,label,description,tone] of stations){
  const station=$(id);
  station.dataset.state=hasLocalData?tone:'idle';
  station.title=description;
  station.setAttribute('aria-label',label+' · '+description);
 }
 $('headBackup').textContent=state==='empty'?'':backupLabel;
 const hideEvidence=Boolean(loadFailure||otherTabChangedPortfolio||!hasLocalData);
 $('datesBackup').hidden=hideEvidence||state==='saved'&&!failedUpload;
 $('datesBackupLabel').textContent=failedUpload?'Drive-Sicherung fehlgeschlagen':backupLabel;
 $('dataStatusHint').textContent=hideEvidence?storageLabel:
  (navigator.onLine?'':'Offline · ')+'Details beim jeweiligen Konto';
 $('dataStatus').querySelector('dl').hidden=hideEvidence;
 $('statusBackup').textContent=[
  failedUpload?'⚠ Drive-Sicherung fehlgeschlagen':state==='due'?backupLabel:'',
  driveBackupAt?'Letzte Drive-Sicherung '+new Date(driveBackupAt).toLocaleString('de-AT',{dateStyle:'medium',timeStyle:'short'}):'',
  localBackupAt?localBackupLabel:''
 ].filter(Boolean).join(' · ')||backupLabel;
 const backupStrip=$('systemBackupStrip');
 backupStrip.dataset.tone=!hasLocalData?'neutral':storageTone==='ok'&&localBackupAt&&driveSaved?'positive':'attention';
 backupStrip.hidden=$('systemAccountCount').hidden=!hasPortfolioEntries;

 syncBackupHeaderAction();
 if(summaryOnly||element.classList.contains('lab-loading'))return;
 const localStatus=value&&Number.isFinite(date.getTime())
  ?'Zuletzt für einen Download erstellt: '+date.toLocaleDateString('de-AT')+' · '+date.toLocaleTimeString('de-AT',{hour:'2-digit',minute:'2-digit'})+'. Prüfe, ob du die Datei sicher abgelegt hast.'
  :driveBackupAt?'Noch kein lokales Backup erstellt.'
  :hasLocalData?'Noch kein Backup erstellt. Sichere deine lokalen Daten regelmäßig.':'Noch kein Backup erstellt.';
 const lastDrive=driveBackupAt?'Letzte erfolgreiche Drive-Sicherung: '+new Date(driveBackupAt).toLocaleString('de-AT')+'.':'';
 const setupHint=model.holdingObservations
  ?'Diese Sicherung enthält Bestandsnachweise. Zum Wiederherstellen benötigst du FolioLab mit Unterstützung für Datenversion 8. Ältere Versionen können sie nicht öffnen.'
  :model.openingPositions.some(o=>o.setupObservation)
  ?'Neue Sicherungen enthalten Bestandsnachweise. Zum Wiederherstellen benötigst du FolioLab mit Unterstützung für Datenversion 7. Ältere Versionen können sie nicht öffnen.':'';
 const text=[failedUpload?'Drive-Sicherung fehlgeschlagen.':'',lastDrive,localStatus,setupHint].filter(Boolean).join(' ');
 if(element.textContent!==text)element.textContent=text;
}
let dialogOpener=null,editorSubmitting=false;
// One modal and one discard guard. A step owns its transient data until
// cancellation, successful commit or an explicitly accepted replacement.
function releaseSetup(){
 if(!editor?.setup)return;
 editor.setup.clear();
 $('setupDialog').hidden=true;
 $('editorForm').hidden=false;
 $('editDialog').setAttribute('aria-labelledby','dialogTitle');
 editor=null;
}
const holdingsHost={
 begin(step,restore){
  if($('editDialog').open||!canOpenModal($('editDialog')))return false;
  releaseSetup();
  editor?.cancelCSVAnalysis?.();
  dialogOpener=modalOpener();
  editor={setup:step,restore,submitBlocked:true};
  $('editorForm').hidden=true;
  $('setupDialog').hidden=false;
  $('editDialog').setAttribute('aria-labelledby','setupTitle');
  return true;
 },
 show:()=>openModal($('editDialog'),dialogOpener),
 active:step=>editor?.setup===step&&$('editDialog').open,
 close:closeDialog,
 mayReplace:()=>editorDiscardGuard.mayClose(),
 csv(step){
  if(!this.active(step)||editor.restore||step.isBusy())return;
  assertBookingWritable();
  if(!this.mayReplace())return;
  releaseSetup();
  openCSVImport({openPicker:true});
 }
};
const editorDiscardGuard=createDialogDiscardGuard($('editDialog'),{
 isDirty:()=>Boolean(editor?.dirty||editor?.setup?.isDirty()),
 isBusy:()=>editorSubmitting||editor?.setup?.isBusy(),
 onClose:()=>{
  if($('editDialog').open)return;
  // Setup has already restored the opener or focused the committed result.
  if(editor?.setup){releaseSetup();dialogOpener=null;return;}
  editor?.cancelCSVAnalysis?.();
  if(editor?.walletLink)$('dialogFields').replaceChildren();
  const routeChanged=editor?.routeChanged;
  editor=null;
  const opener=dialogOpener;dialogOpener=null;
  if(routeChanged)return;
  if(opener?.dataset.walletPosition&&page==='more'){
   const focused=document.activeElement;
   if(!focused||focused===document.body||focused===opener||$('editDialog').contains(focused))
    focusWalletSource(opener.dataset.walletPosition);
   return;
  }
  if(['linked-object-bookings','edit-provider'].includes(opener?.dataset.action)){
   // The modal restores focus when it closes. Its queued close event must
   // preserve a subsequent move to another control.
   const focused=document.activeElement;
   if(focused&&focused!==document.body&&focused!==opener&&!$('editDialog').contains(focused))return;
  }
  if(opener?.dataset.action==='linked-object-bookings'){
   if(!opener.isConnected&&page==='positions'){
    const row=$('positionList').querySelector('[data-position-id="'+CSS.escape(opener.dataset.id)+'"]');
    const detail=row?.querySelector('.position-detail-actions:not([hidden]) .holding-expand');
    if(detail){detail.open=true;detail.querySelector('[data-action="linked-object-bookings"]').focus({preventScroll:true});return;}
   }
  }
  if(opener?.isConnected)opener.focus({preventScroll:true});else if(page==='positions'&&qualityReviewOpen){const replacement=[...$('qualityReviewList').querySelectorAll('[data-action]')].find(el=>el.dataset.id===opener?.dataset.id&&el.dataset.action===opener?.dataset.action);(replacement||$('qualityReviewHeading')).focus({preventScroll:true});}else if(positionSelecting)$('positionSelectionTools').querySelector('[data-action=preview-removal]')?.focus({preventScroll:true});else if(page==='positions')($('positionListHead').querySelector('button')||$('addWizard')).focus({preventScroll:true});else if(page==='history'){$('pageTitle').tabIndex=-1;$('pageTitle').focus({preventScroll:true});}else if(page==='bookings'&&opener?.dataset.bookingRowAction==='edit-direct')(bookingRowAction(opener.dataset.id,'edit-direct')||$('openCSVImport')).focus({preventScroll:true});else if(page==='bookings')($('bookingListHead').querySelector('[data-booking-manage]')||$('bookingTransferAction')||$('addBooking')).focus({preventScroll:true});else if(['more','dashboard'].includes(page)){const scope=$(page==='more'?'providerSettings':'dashboardPage'),replacement=[...scope.querySelectorAll('[data-action]')].find(el=>el.dataset.action===opener?.dataset.action&&el.dataset.id===opener?.dataset.id);if(replacement)replacement.focus({preventScroll:true});else{$('pageTitle').tabIndex=-1;$('pageTitle').focus({preventScroll:true});}}
 }
});
const dialogSaveLabel=title=>title.startsWith('Anbieter')?'Anbieter speichern'
 :title.startsWith('Konto')?'Konto speichern'
 :title.startsWith('Position')?'Position speichern'
 :title.startsWith('Buchung')?'Buchung speichern'
 :title.startsWith('Wallet')?'Coins hinzufügen'
 :title.startsWith('CSV')?'Buchungen importieren':'Speichern';
function showDialog(title,kicker,html,onSave,{readOnly=false}={}){
 if(loadFailure&&!readOnly){notify(isNewerPortfolioVersion()?loadFailure.message:'Portfolio nicht lesbar. Bitte zuerst Originaldaten sichern und wiederherstellen.',true);return;}
 if(!canOpenModal($('editDialog'))||($('editDialog').open&&editor?.setup))return;
 releaseSetup();
 editor?.cancelCSVAnalysis?.();
 if(!$('editDialog').open){
  const opener=modalOpener();
  dialogOpener=opener?.closest('dialog')?document.activeElement:opener;
 }
 editor={onSave,dirty:false,readOnly};
 $('dialogTitle').textContent=title;
 if($('dialogFields').contains($('dialogError')))$('editorForm').insertBefore($('dialogError'),$('editorForm').querySelector('.dialog-footer'));
 $('dialogFields').innerHTML=html;
 $('dialogError').textContent='';
 $('dialogError').classList.add('hidden');
 $('saveDialog').hidden=false;
 $('saveDialog').textContent=readOnly?'Prüfen':dialogSaveLabel(title);
 $('cancelDialog').textContent=readOnly?'Schließen':'Abbrechen';
 $('editDialog').classList.remove('position-removal-dialog');
 $('saveDialog').disabled=false;$('saveDialog').classList.remove('outline','selection-danger');$('saveDialog').classList.add('primary');
 openModal($('editDialog'),dialogOpener);
}
function closeDialog({force=false}={}){return editorDiscardGuard.requestClose({force});}
function providerMatchMarkup(query){
 const found=providerSuggestions(query,6);
 return found.length?found.map(x=>'<button type="button" class="onboarding-suggestion" data-provider-preset="'+esc(x.name)+'"><strong>'+esc(x.name)+'</strong><span>'+esc(types[x.type])+'</span></button>').join(''):'<p class="small-help">Kein Vorschlag? Eigene Anbieterbezeichnung und Typ frei eintragen.</p>';
}
function openCashBalanceCheck(positionId){
 const position=model.positions.find(p=>p.id===positionId&&p.kind==='cash');
 if(!position)return;
 const account=model.accounts.find(a=>a.id===position.accountId),provider=model.providers.find(p=>p.id===position.providerId);
 const currency=position.currency;
 showDialog('Kontostand prüfen','AKTUELLER VERGLEICH',
  '<p class="dialog-intro">'+esc(provider?.name||'Anbieter')+' · '+esc(account?.name||'Konto')+' · '+esc(position.name)+' · '+esc(currency)+'</p>'+
  '<p class="small-help">Vergleiche den aktuellen Bank-Kontostand mit dieser Guthabenposition. Ältere Kontoauszüge eignen sich dafür nicht. Eine Differenz bleibt ein Prüfhinweis; deine Daten bleiben unverändert.</p>'+
  '<label class="field"><span>Aktueller Bank-Kontostand ('+esc(currency)+')</span><input id="cashReference" name="referenceAmount" inputmode="decimal" autocomplete="off" maxlength="55" aria-describedby="cashReferenceHelp"></label>'+
  '<p id="cashReferenceHelp" class="small-help">Betrag in der Kontowährung, z. B. 100,50. Auch 0 oder ein negativer Saldo sind möglich.</p>'+
  '<label class="csv-skip"><input type="checkbox" name="currentReference" id="cashReferenceCurrent"> Ich verwende den aktuellen Kontostand für genau diese Guthabenposition.</label>'+
  '<div id="cashComparisonResult" class="cash-comparison-result" role="status" aria-live="polite" tabindex="-1"></div>',
  values=>{
   $('cashComparisonResult').replaceChildren();
   if(loadFailure||otherTabChangedPortfolio)throw Error('Der Datenstand ist nicht aktuell. Bitte diesen Tab neu laden und erneut prüfen.');
   if(!values.currentReference)throw Error('Bitte bestätigen, dass der Kontostand aktuell ist und zu dieser Guthabenposition gehört.');
   const result=compareCurrentCashBalance(model,{positionId,referenceAmount:values.referenceAmount,currency});
   const amount=value=>value.replace('.',',')+' '+currency;
   const output=$('cashComparisonResult');
   output.replaceChildren();
   const heading=document.createElement('h3');heading.textContent=result.status==='matched'?'Kontostände stimmen rechnerisch überein':'Differenz prüfen';
   const detail=document.createElement('p');detail.textContent='In FolioLab: '+amount(result.recordedExact)+' · Bank: '+amount(result.referenceExact)+' · Differenz (Bank minus FolioLab): '+amount(result.differenceExact);
   const basis=document.createElement('p');basis.className='small-help';basis.textContent=result.basis==='opening-and-journal'
    ?'Der erfasste Bestand ist mit Anfangsbestand und Finanzjournal rechnerisch konsistent. Das bestätigt keine vollständige Bankhistorie.'
    :'Vergleich mit dem erfassten Bestand. Ohne Journalbewegungen ist keine Bankhistorie rekonstruiert.';
   const help=document.createElement('p');help.className='small-help';help.textContent=result.status==='matched'
    ?'Diese Prüfung speichert keinen Beleg und verändert keine Buchung.'
    :'Prüfe Kontozuordnung, fehlende oder doppelte Buchungen, Gebühren und Buchungszeitpunkte. Eine Differenz ist keine automatische Einzahlung.';
   output.append(heading,detail,basis,help);output.focus({preventScroll:true});
   return false;
  },{readOnly:true});
 const clear=()=>{$('cashComparisonResult').replaceChildren();$('dialogError').classList.add('hidden');};
 $('cashReference').addEventListener('input',clear);
 $('cashReferenceCurrent').addEventListener('change',clear);
}
function openProvider(p){
 showDialog(p?'Anbieter bearbeiten':'Anbieter hinzufügen','FREIE ANBIETERWAHL',
 '<p class="dialog-intro">Name eingeben, z. B. „f“, und einen passenden Anbieter aus den Vorschlägen wählen. Der Typ wird vorgeschlagen, kann aber geändert werden. Die Liste funktioniert offline; es findet keine Internetsuche statt.</p>'+
 '<label class="field"><span>Anbietername</span><input name="name" id="providerName" required maxlength="80" autocomplete="off" value="'+esc(p?.name||'')+'" placeholder="z. B. Flatex, Trade Republic …"></label>'+
 '<div id="providerMatches" class="onboarding-suggestions" role="region" aria-label="Anbietervorschläge"></div>'+
 '<label class="field"><span>Typ</span><select name="type" id="providerType">'+options(Object.entries(types),p?.type||providerExact(p?.name)?.type||'broker')+'</select></label>',
 async (v)=>{
  const name=String(v.name||'').trim();
  // Provider names are not IDs: prevent accidental duplicates from common suggestions.
  const duplicate=model.providers.find(x=>x.id!==p?.id&&x.name.trim().toLocaleLowerCase('de')===name.toLocaleLowerCase('de'));
  if(duplicate)throw Error('Diesen Anbieter gibt es bereits. Bitte den bestehenden Anbieter auswählen.');
  const x=createProvider({...v,name,id:p?.id});
  if(p)model.providers=model.providers.map(a=>a.id===p.id?x:a);else model.providers.push(x);
  await save();notify('Anbieter gespeichert.');
 });
 const name=$('providerName'),matches=$('providerMatches'),type=$('providerType');
 const show=()=>{matches.innerHTML=providerMatchMarkup(name.value);matches.classList.toggle('hidden',!name.value.trim());};
 name.addEventListener('input',()=>{const exact=providerExact(name.value);if(exact)type.value=exact.type;show();});
 name.addEventListener('change',()=>{const exact=providerExact(name.value);if(exact)type.value=exact.type;});
 matches.addEventListener('click',e=>{
  const btn=e.target.closest('[data-provider-preset]');if(!btn)return;
  const item=providerExact(btn.dataset.providerPreset);if(!item)return;
  name.value=item.name;type.value=item.type;if(editor)editor.dirty=true;matches.classList.add('hidden');name.focus();
 });
}
function accountMatchMarkup(providerId,query){
 const provider=model.providers.find(p=>p.id===providerId);
 const list=accountSuggestions(provider?.type||'other',query).slice(0,6);
 return list.length?list.map(([name,type])=>'<button type="button" class="onboarding-suggestion" data-account-preset="'+esc(name)+'"><strong>'+esc(name)+'</strong><span>'+esc(accountTypes[type])+'</span></button>').join(''):'<p class="small-help">Eigene Kontobezeichnung möglich.</p>';
}
function openLegacyOpeningDate(positionId){
 const previous=model,opening=previous.journalEntries.find(entry=>entry.type==='legacy-opening'&&entry.date===null&&
  entry.postings[0].positionId===positionId);
 if(!opening)throw Error('Diese Eröffnung hat bereits ein Datum.');
 const expected=JSON.stringify(previous),today=new Date().toISOString().slice(0,10);
 showDialog('Eröffnung datieren','POSITIONEN',
  '<p class="dialog-intro">Übernimm das Wirksamkeitsdatum aus dem Bestandsnachweis. Ab diesem Tag kann der Verlauf mit passenden Kursen berechnet werden.</p>'+
  field('Belegtes Eröffnungsdatum','date','','date','required max="'+today+'"'),async values=>{
   const date=values.date;
   if(!validCalendarDate(date)||date>today)throw Error('Bitte ein belegtes Datum bis heute auswählen.');
   await portfolioStore.assertCurrent();
   if(JSON.stringify(model)!==expected)throw Error('Der Datenstand wurde geändert. Bitte erneut prüfen.');
   const draft=structuredClone(model),entry=draft.journalEntries.find(entry=>entry.id===opening.id);
   if(draft.journalEntries.some(other=>other.id!==entry.id&&other.date&&other.date<date&&
    other.postings.some(post=>post.positionId===positionId&&post.quantityDeltaExact!==null)))
    throw Error('Das Eröffnungsdatum liegt nach einer vorhandenen Buchung.');
   entry.date=date;
   draft.openingPositions.find(row=>row.positionId===positionId).asOf=date;
   safeImport(draft);
   await save(draft);
   notify('Eröffnungsdatum gespeichert.');
  });
}
function openAccount(a,defaultProviderId){
 const interestAsOf=localToday();
 const first=!a&&!model.providers.length;
 const providerId=a?.providerId||defaultProviderId||(first?'__new__':model.providers.length===1?model.providers[0].id:'');
 const provider=model.providers.find(p=>p.id===providerId),suggestion=suggestedAccountForProvider(provider?.type||(first?'broker':'other'));
 showDialog(a?'Konto bearbeiten':first?'Konto oder Depot einrichten':'Konto hinzufügen','KONTEN UND DEPOTS',
 '<p class="dialog-intro">'+(first?'Anbieter und Konto werden gemeinsam gespeichert. Name, Kontotyp und Währung kannst du anpassen.':'Anbieter auswählen und einen Kontonamen eintippen. Passende Kontotypen werden vorgeschlagen; Name und Typ bleiben frei bearbeitbar.')+'</p>'+
 '<label class="field"'+(first?' hidden':'')+'><span>Anbieter</span><select id="accountProvider" name="providerId" required><option value="">Anbieter auswählen</option>'+
 options([...model.providers.map(p=>[p.id,p.name]),...(!a?[['__new__','+ Neuen Anbieter anlegen']]:[])],providerId)+'</select></label>'+
 (!a?'<div id="accountNewProvider"'+(first?'':' hidden')+'><label class="field"><span>Anbietername</span><input name="providerName" id="providerName" maxlength="80" autocomplete="off"></label>'+
 '<div id="providerMatches" class="onboarding-suggestions" role="region" aria-label="Anbietervorschläge" hidden></div>'+
 '<label class="field"><span>Anbietertyp</span><select name="providerType" id="providerType">'+options(Object.entries(types),'broker')+'</select></label></div>':'')+
 '<label class="field"><span>Kontoname</span><input name="name" id="accountName" type="text" required maxlength="100" autocomplete="off" value="'+esc(a?.name||suggestion[0])+'" placeholder="Girokonto, Wertpapierdepot …"></label>'+
 '<div class="onboarding-suggestions" id="accountMatches" role="region" aria-label="Kontovorschläge"></div>'+
 '<div class="field-row"><label class="field"><span>Kontotyp</span><select name="type" id="accountType">'+options(Object.entries(accountTypes),a?.type||suggestion[1])+'</select></label>'+
 '<label class="field"><span>Kontowährung</span><select id="accountCurrency" name="currency">'+options([...new Set(['EUR','USD','CHF','GBP','CAD','AUD','JPY','SEK','NOK',a?.currency].filter(Boolean))].map(c=>[c,c]),a?.currency||'EUR')+'</select></label></div>'+
 (a?'':('<label class="field"><span id="accountOpeningLabel">Startguthaben (EUR) · optional</span><input id="accountOpeningAmount" name="initialBalance" type="text" inputmode="decimal" placeholder="z. B. 2500"></label>'+
 '<label class="field hidden" id="accountOpeningFxWrap"><span>EUR je Einheit Kontowährung (manueller Umrechnungskurs)</span><input name="openingFxRate" id="accountOpeningFx" type="number" min="0.00000001" step="any" placeholder="z. B. 0.92"><small>Nur bei einem Startguthaben in Fremdwährung erforderlich; keine automatische Schätzung.</small></label>'+
 '<label class="field"><span>Datum des Anfangsbestands (dokumentarisch)</span><input name="initialBalanceDate" type="date" max="'+new Date().toISOString().slice(0,10)+'" value="'+new Date().toISOString().slice(0,10)+'"></label><p class="small-help">Der Startbetrag wird am gewählten Datum als Einzahlung gebucht.</p>'))+cashTermsFormMarkup(a?.cashTerms,esc,options)+interestFormMarkup(a?.interestTerms,esc,options,{canForecast:Boolean(a),asOf:interestAsOf})+
 (a?'<button type="button" class="danger-link" id="deleteAccount">Konto löschen</button>':''),
 async v=>{
  if(a&&a.providerId!==v.providerId&&model.positions.some(p=>p.accountId===a.id))throw Error('Konto mit Positionen kann nicht zu einem anderen Anbieter verschoben werden.');
  // Validate account and opening valuation before mutating either collection.
  const draft=structuredClone(model);
  const cashTerms=cashTermsFromForm(v,a?.cashTerms),interestTerms=interestTermsFromForm($('editorForm'));
  const next=a?createAccount({...v,id:a.id,cashTerms,interestTerms},draft):appendOnboardingAccount(draft,{
   providerId:v.providerId,providerName:v.providerName,providerType:v.providerType,accountId:'__new__',
   accountName:v.name,accountType:v.type,accountCurrency:v.currency,cashTerms,interestTerms
  }).account;
  const opening=a?null:openingCashInput({amount:v.initialBalance,currency:next.currency,fxRate:v.openingFxRate});
  const openingDate=String(v.initialBalanceDate||'').trim();
  if(opening&&(!/^\d{4}-\d{2}-\d{2}$/.test(openingDate)||Number.isNaN(Date.parse(openingDate))||new Date(openingDate+'T12:00:00Z').toISOString().slice(0,10)!==openingDate||openingDate>new Date().toISOString().slice(0,10)))throw Error('Bitte ein gültiges Anfangsbestandsdatum bis heute angeben.');
  if(a)draft.accounts=draft.accounts.map(x=>x.id===a.id?next:x);
  if(!a&&!opening&&String(v.initialBalance??'').trim()&&['checking','savings'].includes(next.type)){
   const position=createPosition({kind:'cash',name:next.currency+' Guthaben',symbol:next.currency,quantity:'0',price:1,
    currency:next.currency,providerId:next.providerId,accountId:next.id},draft);
   draft.positions.push(position);
  }
  if(opening){
   const position=createPosition({...opening,quantity:'0',providerId:next.providerId,accountId:next.id},draft);
   draft.positions.push(position);
   executeTransaction(draft,{type:'deposit',date:openingDate,positionId:position.id,quantity:opening.quantity,fxRate:opening.fxRate,opening:{boundary:'start'}});
  }
  if(busy)throw Error('Kurs- oder Wallet-Abruf läuft. Bitte nach dem Abschluss erneut speichern.');
  draft.settings.lastAccountId=next.id;await save(draft);notify(v.providerId==='__new__'?'Anbieter und Konto gespeichert.':'Konto gespeichert.');
 });
 if(a)$('deleteAccount').addEventListener('click',()=>confirmObjectRemoval('account',a.id,{fromDialog:true}));
 bindCashTermsForm($('editorForm'));
 bindInterestForm($('editorForm'),{onEdit:()=>{if(editor)editor.dirty=true;},calculate:async parameters=>{
  if(loadFailure||otherTabChangedPortfolio)throw Error('Der Datenstand ist nicht aktuell. Bitte diesen Tab neu laden.');
  await portfolioStore.assertCurrent();
  if($('accountCurrency').value!==a.currency)throw Error('Kontowährung wurde geändert. Bitte zuerst speichern und Kontozuordnung prüfen.');
  if($('cashTermsEnabled').checked&&$('fixedTerm').checked)throw Error('Diese Prognose gilt für Tagesgeld, nicht für Festgeld.');
  return forecastAccountInterest(model,{...parameters,accountId:a.id,asOf:interestAsOf});
 }});
 const providerSelect=$('accountProvider'),name=$('accountName'),type=$('accountType'),area=$('accountMatches');
 if(!a){
  const currency=$('accountCurrency'),amount=$('accountOpeningAmount'),wrap=$('accountOpeningFxWrap'),fx=$('accountOpeningFx');
  const providerName=$('providerName'),providerType=$('providerType'),matches=$('providerMatches');
  const updateSuggestion=typeId=>{
   if(name.dataset.userEdited)return;
   const [label,accountType]=suggestedAccountForProvider(typeId);
   name.value=label;type.value=accountType;
  };
  const setProviderType=typeId=>{providerType.value=typeId;updateSuggestion(typeId);};
  providerName.addEventListener('input',()=>{
   const exact=providerExact(providerName.value);
   if(exact)setProviderType(exact.type);
   matches.innerHTML=providerMatchMarkup(providerName.value);
   matches.hidden=!providerName.value.trim();
  });
  matches.addEventListener('click',event=>{
   const preset=event.target.closest('[data-provider-preset]');if(!preset)return;
   const exact=providerExact(preset.dataset.providerPreset);if(!exact)return;
   providerName.value=exact.name;setProviderType(exact.type);matches.hidden=true;
   if(editor)editor.dirty=true;
   providerName.focus();
  });
  providerType.addEventListener('change',()=>updateSuggestion(providerType.value));
  providerSelect.addEventListener('change',()=>{
   const add=providerSelect.value==='__new__';
   $('accountNewProvider').hidden=!add;providerName.required=add;
   if(add){updateSuggestion(providerType.value);providerName.focus();}
  });
  providerName.required=first;
  type.addEventListener('change',()=>{name.dataset.userEdited='true';});
  let previousCurrency=currency.value;
  const sync=()=>{
   $('accountOpeningLabel').textContent='Startguthaben ('+currency.value+') · optional';
   wrap.classList.toggle('hidden',currency.value==='EUR');
   fx.required=currency.value!=='EUR'&&amount.value.trim()!=='';
  };
  currency.addEventListener('change',()=>{
   if(amount.value.trim()&&currency.value!==previousCurrency&&!confirm('Das eingetragene Startguthaben wird als '+currency.value+' statt '+previousCurrency+' gespeichert. Fortfahren?')){
    currency.value=previousCurrency;return;
   }
   previousCurrency=currency.value;sync();
  });
  amount.addEventListener('input',sync);sync();
 }
 const show=()=>{area.innerHTML=accountMatchMarkup(providerSelect.value,name.value);area.classList.toggle('hidden',!name.value.trim());};
 const align=()=>{const p=model.providers.find(x=>x.id===providerSelect.value),exact=accountExact(name.value,p?.type||'other');if(exact)type.value=exact[1];};
 providerSelect.addEventListener('change',()=>{
  const p=model.providers.find(x=>x.id===providerSelect.value),next=suggestedAccountForProvider(p?.type||'other');
  if(!a&&p&&!name.dataset.userEdited){name.value=next[0];type.value=next[1];}
  show();
 });
 name.addEventListener('input',()=>{name.dataset.userEdited='true';align();show();});
 name.addEventListener('change',align);
 area.addEventListener('click',e=>{
  const btn=e.target.closest('[data-account-preset]');if(!btn)return;
  name.value=btn.dataset.accountPreset;name.dataset.userEdited='true';if(editor)editor.dirty=true;align();area.classList.add('hidden');name.focus();
 });
}
function posForm(p){const providerOptions=model.providers.map(x=>[x.id,x.name]);const preferred=model.accounts.find(a=>a.id===model.settings.lastAccountId&&a.providerId===(p?.providerId||model.providers[0]?.id));const currentAccount=p?.accountId||preferred?.id||model.accounts.find(a=>a.providerId===(p?.providerId||model.providers[0]?.id))?.id;const curr=p?.currency||'EUR';const kind=p?.kind||'etf';const coin=p?.coinId||'';const w=p?.wallet;const walletNetworks=[['btc','Bitcoin'],['btc-hd','Bitcoin HD (xpub / ypub / zpub)'],['xrp','XRP Ledger (XRP)'],['xrp-token','XRP Trust-Line Token'],['evm','EVM-Native Coin (Ethereum u. a.)'],['erc20','EVM-Token / ERC-20'],['sol','Solana (SOL)'],['spl','Solana Token / SPL']];
 // Discovery supports more existing identities than the manual setup menu.
 // Keep that identity selected; never let a native select silently fall back to Bitcoin.
 if(w?.chain&&!walletNetworks.some(([id])=>id===w.chain))walletNetworks.push([w.chain,({'sol-stake':'Solana Stake-Account','sonic-stake':'Sonic Staking','cosmos':'Cosmos Hub','cosmos-stake':'Cosmos Delegation','cosmos-unbonding':'Cosmos Unbonding','hedera':'Hedera','near':'NEAR','near-locked':'NEAR gesperrter Bestand'}[w.chain]||w.chain)+' · bestehende Verknüpfung']);
 return `<p class="dialog-intro">Prüfe die wichtigsten Positionsdaten. Weitere Zuordnungen und technische Angaben findest du in den aufklappbaren Bereichen.</p>
<div class="field-row"><label class="field"><span>Anbieter</span><input type="search" id="positionProviderSearch" class="picker-search" autocomplete="off" placeholder="Suchen, z. B. f → Flatex" aria-label="Anbieter filtern"><select name="providerId" id="positionProvider" required>${options(providerOptions,p?.providerId||model.providers[0]?.id)}</select></label><label class="field"><span>Konto / Depot</span><input type="search" id="positionAccountSearch" class="picker-search" autocomplete="off" placeholder="Konto suchen" aria-label="Konten filtern"><select name="accountId" id="positionAccount" required>${options(model.accounts.filter(a=>a.providerId===(p?.providerId||model.providers[0]?.id)).map(a=>[a.id,a.name]),currentAccount)}</select></label></div>
<details class="advanced-apis position-editor-optional" id="securityGroup"><summary>Wertpapier suchen und zuordnen</summary><p class="small-help">Optional: Zuerst lokaler Katalog und Referenzliste, danach Xetra-Suche mit eigenem Alpha-Vantage-Schlüssel (unter „Mehr“) nach ISIN, Ticker oder Name. Übernommene Stammdaten bitte prüfen. Stückzahl und Kurs werden nicht überschrieben.</p><div class="inline-actions"><label class="field"><span>Suche</span><input id="securityQuery" placeholder="ISIN, Ticker oder Fondsname"></label><button type="button" class="btn outline" id="securitySearch">Suchen</button></div><div class="security-results hidden" id="securityResults"></div></details>
<div class="field-row"><label class="field"><span>Anlageklasse</span><select name="kind" id="positionKind">${options(Object.entries(TYPES),kind)}</select></label>${field('Name / Bezeichnung','name',p?.name||'','text','required maxlength="110" placeholder="Oder selbst eintippen"')}</div>
<div class="field-row">${field('Ticker / Symbol','symbol',p?.symbol||'','text','maxlength="32"')}${field('ISIN (optional)','isin',p?.isin||'','text','maxlength="20"')}</div><div id="exchangeField"><div class="field-row">${field('Handelsplatz (z. B. Xetra)','exchange',p?.exchange||'','text','maxlength="60"')}${field('Börsen-MIC (optional, z. B. XETR)','mic',p?.mic||'','text','maxlength="8"')}</div></div>
<div id="marketIdentifiers"><details class="advanced-apis"><summary>Externe Börsenkürzel (optional)</summary><p class="small-help">Nur den Ticker derselben ISIN, Handelswährung und Börsennotierung verwenden. Ein falsches Kürzel kann falsche Kurse liefern.</p><div class="field-row">${field('EODHD (z. B. VWCE.XETRA)','eodhdSymbol',p?.eodhdSymbol||'','text','maxlength="45"')}</div></details></div>
<div class="field-row three">${field('Stückzahl / Bestand','quantity',p?.quantityExact??p?.quantity??0,'text',p?.managementSource==='transactions'?'readonly aria-label="Über Buchungen verwalteter Bestand"':'inputmode="decimal" required')}${field('Kurs pro Stück','price',p?.price??0,'number','step="any" min="0" required')}<label class="field"><span>Kurswährung</span><select name="currency" id="positionCurrency">${options(['EUR','USD','CHF','GBP','CAD','AUD','JPY','NOK','SEK','DKK','PLN','CZK','HUF','NZD','SGD'].map(x=>[x,x]),curr)}</select></label></div>
<div id="fxWrap">${field('EUR je Einheit Kurswährung (z. B. USD → EUR)','fxRate',p?.fxRate??'','number','step="any" min="0.00000001"')}</div>
<div class="dialog-group" id="coinGroup"><strong>CoinGecko-Zuordnung (für automatische Kryptokurse)</strong>${field('CoinGecko-ID','coinId',coin,'text','placeholder="z. B. bitcoin, ethereum, solana"')}<div class="inline-actions"><label class="field"><span>Coin suchen</span><input type="search" id="coinQuery" placeholder="Name oder Symbol"></label><button type="button" class="btn outline" id="coinCatalogLoad">Alle Coins laden</button></div><div class="coin-results hidden" id="coinResults"></div></div>
<div class="dialog-group" id="walletGroup"><label class="checkbox-line"><input type="checkbox" name="walletEnabled" id="walletEnabled" ${w?.enabled?'checked':''}> Bestand per öffentlicher Wallet-Adresse abfragen</label><p class="dialog-intro">Nur Watch-only. Niemals private Schlüssel oder Wiederherstellungswörter eingeben. Bitcoin-HD unterstützt öffentliche xpub/ypub/zpub-Account-Keys. Ledger kann auch für Native SegWit (bc1q…) einen xpub exportieren; wähle bei Bedarf den passenden Adresstyp. Kein Taproot (bc1p).</p><div id="walletDetails"><label class="field"><span>Netzwerk</span><select name="walletChain" id="walletChain">${options(walletNetworks,w?.chain||'btc')}</select></label>${field('Öffentliche Adresse','walletAddress',w?.address||'','text','maxlength="180" autocomplete="off" placeholder="Wallet-Adresse (kein privater Schlüssel)"')}<div id="walletHdField"><label class="field"><span>Bitcoin-HD-Adresstyp</span><select name="walletHdType" id="walletHdType">${options([['auto','Automatisch erkennen (Ledger: Native SegWit zuerst)'],['p2wpkh','Native SegWit (bc1q…)'],['p2sh-p2wpkh','Nested SegWit (3…)'],['p2pkh','Legacy (1…)']],w?.addressType||'auto')}</select></label><p class="small-help">Der xpub-Präfix allein bestimmt bei Ledger nicht den Adresstyp. Ohne nachweisbaren Verlauf wird der Bestand bei automatischer Erkennung nicht auf null gesetzt.</p></div><div id="tokenFields">${field('Token-Contract / Mint','walletContract',w?.contract||'','text','maxlength="120"')}${field('Token-Dezimalstellen','walletDecimals',w?.decimals??18,'number','min="0" max="30" step="1"')}</div><div id="chainIdField">${field('EVM Chain-ID','walletChainId',w?.chainId??1,'number','min="1" step="1"')}</div></div></div>
<details class="advanced-apis"><summary>Einstandswert (optional)</summary><p class="small-help">Nur den tatsächlich bekannten gesamten Anschaffungswert des aktuellen Bestands in EUR eintragen. Leer lassen, wenn unbekannt.</p>${field('Einstandswert in EUR','costBasisEUR',p?.costBasisEUR??'','number','min="0" step="any" placeholder="Unbekannt"')}</details>
<details class="advanced-apis" id="defiPosition"><summary>Wirtschaftliche Position / DeFi (optional)</summary><p class="small-help">Sicherheiten, Liquid Staking und derivative Positionen bewusst zuordnen. Kein automatisches Entfernen oder Bewerten.</p><label class="field"><span>Wirtschaftliche Funktion</span><select name="economicRole" id="defiRole">${options([['standard','Normal'],['collateral','Hinterlegt / Collateral'],['liquid-staking','Liquid Staking'],['vault','Vault'],['liquidity-pool','Liquidity Pool'],['lending','Lending'],['borrowed','Geliehene Assets / Verbindlichkeit'],['wrapped','Wrapped Token']],p?.economicRole||'standard')}</select></label><label class="field"><span>In der Vermögenssumme</span><select name="valuationMode" id="defiValuation">${options([['included','Anrechnen'],['excluded','Nicht anrechnen (bereits durch andere Position repräsentiert)'],['liability','Als Verbindlichkeit abziehen']],p?.valuationMode||'included')}</select></label><label class="field"><span>Wird repräsentiert durch</span><select name="representedByPositionId" id="defiRepresented" aria-describedby="defiGuidance">${options([['','Keine Zuordnung'],...model.positions.filter(x=>x.id!==p?.id).map(x=>[x.id,x.name])],p?.representedByPositionId||'')}</select></label><p id="defiGuidance" class="economic-guidance" role="status" aria-live="polite"></p></details>${field('Notiz (optional)','notes',p?.notes||'','text','maxlength="300"')}<div class="small-help">Kurse für Fremdwährungen werden nur mit einem gültigen EUR-Umrechnungskurs korrekt berücksichtigt. Wallet-Adressen werden beim Abruf an den jeweiligen Blockchain-Dienst gesendet.</div>${p?`<button type="button" class="danger-link" id="deletePosition">Position löschen</button>`:''}`;}
function syncEconomicPositionForm(){
 const role=$('defiRole'),mode=$('defiValuation'),linked=$('defiRepresented'),hint=$('defiGuidance');
 if(!role||!mode||!linked||!hint)return;
 const target=model.positions.find(x=>x.id===linked.value);
 const state=economicFormGuidance(role.value,mode.value,linked.value,target?.valuationMode||'included');
 linked.required=state.targetRequired;
 linked.setAttribute('aria-required',String(state.targetRequired));
 role.setAttribute('aria-invalid',String(state.roleInvalid));
 hint.textContent=state.message;
 hint.classList.toggle('economic-guidance-warning',state.warning);
}
function refreshPositionAccounts(){
 const select=$('positionAccount'),selected=select.dataset.selectedAccountId||select.value;
 const provider=$('positionProvider').value,kind=$('positionKind').value;
 const q=String($('positionAccountSearch')?.value||'').trim().toLocaleLowerCase('de');
 const accounts=model.accounts.filter(a=>a.providerId===provider&&(!q||a.name.toLocaleLowerCase('de').includes(q)))
  .sort((a,b)=>Number(b.type===suggestedAccountType(kind))-Number(a.type===suggestedAccountType(kind)));
 // A filter only changes visibility, never the confirmed account selection.
 select.innerHTML=options(accounts.map(a=>[a.id,a.name]),selected);
 if(!accounts.some(a=>a.id===selected))select.selectedIndex=-1;
 select.required=true;
}
function refreshPositionProviders(){
 const q=String($('positionProviderSearch')?.value||'').trim().toLocaleLowerCase('de');
 const select=$('positionProvider'),selected=select.dataset.selectedProviderId||select.value;
 const providers=model.providers.filter(p=>!q||p.name.toLocaleLowerCase('de').includes(q));
 select.innerHTML=options(providers.map(p=>[p.id,p.name]),selected);
 if(!providers.some(p=>p.id===selected))select.selectedIndex=-1;
 refreshPositionAccounts();
}
function polishPositionEditorLayout(position){
 // Presentation-only rearrangement: move the original, already-populated form
 // controls rather than cloning or recreating them (preserves names and values).
 const selectRow=$('positionProvider').closest('.field-row');
 const picker=document.createElement('details');
 picker.id='positionPickerSearch';
 picker.className='advanced-apis position-editor-optional';
 const pickerTitle=document.createElement('summary');
 pickerTitle.textContent='Anbieter oder Konto suchen';
 const pickerFields=document.createElement('div');
 pickerFields.className='field-row';
 for(const [id,label] of [['positionProviderSearch','Anbieter filtern'],['positionAccountSearch','Konten filtern']]){
  const search=$(id);
  const wrap=document.createElement('label');
  wrap.className='field';
  const heading=document.createElement('span');
  heading.textContent=label;
  wrap.append(heading,search);
  pickerFields.append(wrap);
 }
 picker.append(pickerTitle,pickerFields);
 selectRow.after(picker);
 const identity=$('positionKind').closest('.field-row');
 const ticker=$('positionKind').closest('.field-row').nextElementSibling;
 const holdings=$('positionCurrency').closest('.field-row');
 const fx=$('fxWrap');
 const finder=$('securityGroup');
 ticker.after(holdings,fx,finder);
 const market=document.createElement('details');
 market.id='positionMarketMore';
 market.className='advanced-apis position-editor-optional';
 const marketTitle=document.createElement('summary');
 marketTitle.textContent='Handelsplatz und technische Börsenkürzel';
 market.append(marketTitle,$('exchangeField'),$('marketIdentifiers'));
 finder.after(market);
 const crypto=$('coinGroup');
 const wallet=$('walletGroup');
 const walletMore=document.createElement('details');
 walletMore.id='positionWalletMore';
 walletMore.className='advanced-apis position-editor-optional';
 const walletTitle=document.createElement('summary');
 walletTitle.textContent='Öffentliche Wallet-Verknüpfung (optional)';
 wallet.before(walletMore);
 walletMore.append(walletTitle,wallet);
 if(position?.wallet?.enabled)walletMore.open=true;
 else if(position?.kind==='crypto'){
  if(walletBoundPositions().has(position.id))walletMore.hidden=true;
  else if(walletSourceState?.revision===portfolioStore.revision)walletMore.hidden=walletSourceState.ids.has(position.id);
  else if(portfolioStore.isIndexedDB){
   walletMore.hidden=true;
   void walletIDs().then(ids=>{
    if(walletMore.isConnected&&!ids.has(position.id))walletMore.hidden=false;
   }).catch(()=>{ /* A stale read must not offer a second binding. */ });
  }
 }
}
function refreshPosForm(){const kind=$('positionKind').value,crypto=kind==='crypto';$('coinGroup').classList.toggle('hidden',!crypto);$('walletGroup').classList.toggle('hidden',!crypto);$('securityGroup').classList.toggle('hidden',!['etf','stock','fund'].includes(kind));$('exchangeField').classList.toggle('hidden',!['etf','stock','fund'].includes(kind));$('marketIdentifiers').classList.toggle('hidden',!['etf','stock','fund'].includes(kind));$('positionMarketMore').classList.toggle('hidden',!['etf','stock','fund'].includes(kind));$('positionWalletMore').classList.toggle('hidden',!crypto);const coinCurrency=$('positionCurrency');if(crypto&&coinCurrency.value!=='EUR'){coinCurrency.value='EUR';} if(crypto){const currPos=$('fxWrap').querySelector('input');currPos.value=1;}$('fxWrap').classList.toggle('hidden',coinCurrency.value==='EUR'||crypto);$('walletDetails').classList.toggle('hidden',!$('walletEnabled').checked);const chain=$('walletChain').value;$('tokenFields').classList.toggle('hidden',!['erc20','spl'].includes(chain));$('chainIdField').classList.toggle('hidden',!['evm','erc20'].includes(chain));$('walletHdField').classList.toggle('hidden',chain!=='btc-hd');}
function openPosition(p){if(!p){notify('Diese Position ist nicht mehr verfügbar.',true);return;}++lookupSequence;securityCache.clear();selectedEditorListing=null;showDialog('Position bearbeiten','DEIN PORTFOLIO',posForm(p),async (v)=>{const wallet=v.walletEnabled?{enabled:true,chain:v.walletChain,address:v.walletAddress,contract:v.walletContract,decimals:v.walletDecimals,chainId:v.walletChainId,addressType:v.walletHdType}:null;if(p?.managementSource==='transactions'){v.quantity=p.quantityExact??p.quantity;v.costBasisEUR=p.costBasisEUR;}const listingChanged=Boolean(p&&['kind','symbol','currency','exchange','mic','isin'].some(k=>String(p[k]||'').toUpperCase()!==String(v[k]||'').toUpperCase()));const pos=createPosition({...v,archived:p?.archived,id:p?.id,wallet,managementSource:p?.managementSource,updatedAt:p?.updatedAt,realizedPnLEUR:p?.realizedPnLEUR,
   // Hidden legacy field must survive a normal edit even though TradingView is no longer offered.
   tradingViewSymbol:p?.tradingViewSymbol||'',
   depotStatement:p?.depotStatement,inventoryOpen:p?.inventoryOpen,cashOpenFrom:p?.cashOpenFrom,
   listingSource:selectedEditorListing&&['symbol','currency','exchange','mic','isin'].every(key=>String(v[key]||'').trim().toUpperCase()===selectedEditorListing[key])?selectedEditorListing.source:listingChanged?null:p?.listingSource,
   costBasisExact:p&&String(v.costBasisEUR)===String(p.costBasisEUR)?p.costBasisExact:undefined,
   realizedPnLExact:p?.realizedPnLExact,
   priceExact:p&&String(v.price)===String(p.price)?p.priceExact:undefined,
   priceStatus:listingChanged?'Neue Börsenzuordnung: Kurs prüfen':p&&String(v.price)===String(p.price)?p.priceStatus:null,
   quoteSource:!listingChanged&&p&&String(v.price)===String(p.price)?p.quoteSource:null,
   quoteAsOf:!listingChanged&&p&&String(v.price)===String(p.price)?p.quoteAsOf:null,
   quoteFetchedAt:!listingChanged&&p&&String(v.price)===String(p.price)?p.quoteFetchedAt:null,
   quoteQuality:!listingChanged&&p&&String(v.price)===String(p.price)?p.quoteQuality:null,
   fmpSymbol:p?.fmpSymbol||'',fxRateExact:p&&v.currency===p.currency&&String(v.fxRate)===String(p.fxRate)?p.fxRateExact:undefined,
   fxSource:p&&v.currency===p.currency&&String(v.fxRate)===String(p.fxRate)?p.fxSource:null,
   fxRateDate:p&&v.currency===p.currency&&String(v.fxRate)===String(p.fxRate)?p.fxRateDate:null,
   fxUpdatedAt:p&&v.currency===p.currency&&String(v.fxRate)===String(p.fxRate)?p.fxUpdatedAt:null},model);if(p&&model.priceHistories?.[p.id]&&(pos.symbol!==p.symbol||pos.isin!==p.isin||pos.currency!==p.currency||pos.kind!==p.kind||pos.exchange!==p.exchange||pos.mic!==p.mic))throw Error('Für diese Position ist ein CSV-Kursverlauf gespeichert. Bitte den Kursverlauf vor Änderung von Symbol, ISIN, Börse oder Währung entfernen.');validateEconomicPosition(pos,{positions:p?model.positions.map(a=>a.id===p.id?pos:a):[...model.positions,pos]});if(p)model.positions=model.positions.map(a=>a.id===p.id?pos:a);else model.positions.push(pos);model.settings.lastAccountId=pos.accountId;await save();notify('Position gespeichert.');});polishPositionEditorLayout(p);['positionKind','positionCurrency','walletEnabled','walletChain'].forEach(id=>$(id).addEventListener('change',()=>{if(id==='positionKind')refreshPositionAccounts();refreshPosForm();}));$('positionProvider').dataset.selectedProviderId=$('positionProvider').value;
 $('positionAccount').dataset.selectedAccountId=$('positionAccount').value;
 $('positionAccount').addEventListener('change',e=>{e.target.dataset.selectedAccountId=e.target.value;});
 $('positionProvider').addEventListener('change',e=>{
  e.target.dataset.selectedProviderId=e.target.value;
  $('positionAccount').dataset.selectedAccountId='';
  $('positionAccountSearch').value='';
  refreshPositionAccounts();
 });
 $('positionProviderSearch').addEventListener('input',refreshPositionProviders);
 $('positionAccountSearch').addEventListener('input',refreshPositionAccounts);
 refreshPositionAccounts();refreshPosForm();
 ['defiRole','defiValuation','defiRepresented'].forEach(id=>$(id).addEventListener('change',syncEconomicPositionForm));
 syncEconomicPositionForm();
 $('coinQuery').addEventListener('input',showCoinResults);$('coinCatalogLoad').addEventListener('click',loadCoins);$('securitySearch').addEventListener('click',lookupSecurity);$('securityQuery').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();lookupSecurity();}});if(p)$('deletePosition').addEventListener('click',()=>confirmObjectRemoval('position',p.id,{fromDialog:true}));}
function showCoinResults(){const area=$('coinResults');const term=$('coinQuery').value;const results=searchCatalog(catalog,term);area.classList.remove('hidden');area.innerHTML=results.length?results.map(c=>`<button class="result-item" data-coin="${esc(c.id)}" data-symbol="${esc(c.symbol)}" data-name="${esc(c.name)}" type="button"><span><strong>${esc(c.symbol)}</strong> · ${esc(c.name)}</span><small>${esc(c.id)}</small></button>`).join(''):empty('Kein Treffer. CoinGecko-ID kann auch manuell eingetragen werden.');area.querySelectorAll('[data-coin]').forEach(b=>b.addEventListener('click',()=>{const form=$('editorForm');form.elements.coinId.value=b.dataset.coin;if(!form.elements.name.value)form.elements.name.value=b.dataset.name;form.elements.symbol.value=b.dataset.symbol;form.elements.currency.value='EUR';if(editor)editor.dirty=true;refreshPosForm();area.classList.add('hidden');}));}
async function loadCoins(){const button=$('coinCatalogLoad');button.disabled=true;button.textContent='Lade Katalog …';try{catalog=await coinCatalog(model.settings.coinGeckoKey);fullCatalog=true;notify(`${catalog.length} Kryptowährungen verfügbar.`);showCoinResults();}catch(e){notify(`Katalog nicht erreichbar: ${e.message}`,true);}finally{button.disabled=false;button.textContent=fullCatalog?'Katalog aktualisieren':'Alle Coins laden';}}
const securityCache=new Map();let lookupSequence=0,securityDebounce=null,selectedEditorListing=null;
async function lookupSecurity(){
 const sequence=++lookupSequence,area=$('securityResults'),term=$('securityQuery')?.value.trim();
 if(!term)return notify('Bitte ISIN, Ticker oder Fondsname eingeben.',true);
 area.classList.remove('hidden');area.innerHTML=empty('Suche läuft …');
 try{
  // Cache only per current editor opening, never store secret keys or query responses in backups.
  const cacheKey=term.toUpperCase()+'|'+['alphaVantageKey'].map(k=>Boolean(model.settings[k])).join('-');
  let lookup=securityCache.get(cacheKey);
  if(!lookup){
   lookup=await discoverSecurityListings(term,model.settings);
   if(securityCache.size>25)securityCache.clear();
   securityCache.set(cacheKey,lookup);
  }
  if(sequence!==lookupSequence||!$('securityQuery')||$('securityQuery').value.trim()!==term)return;
  const fields=$('editorForm').elements;
  const existing={isin:fields.isin.value,currency:fields.currency.value,price:fields.price.value};
  const results=rankListings(lookup.results,term,existing);
  const ambiguous=new Set(results.filter(x=>existing.isin&&x.isin===existing.isin).map(x=>[x.mic||x.exchange,x.currency].join('|'))).size>1;
  const note=(ambiguous?'<p role="status">Mehrere Notierungen zur ISIN. Handelsplatz und Kurswährung auswählen.</p>':'')+'<p class="small-help">Quelle: '+esc(lookup.provider.toUpperCase())+' · '+results.length+' Börsennotierungen. Treffer ohne ISIN benötigen zusätzliche Prüfung. Bei anderen Währungen keine automatische Übernahme bestehender Kurse.</p>';
  area.innerHTML=note+(results.length?results.map((a,i)=>{
   const status=listingCompatibility(a,existing);
   const identity=a.isin?' · '+a.isin:' · ISIN nicht bestätigt';
   return '<button class="result-item" type="button" data-security="'+i+'" '+(status.ok?'':'disabled')+
    '><span><strong>'+esc(a.symbol)+'</strong> · '+esc(a.name)+'</span><small>'+
    esc([a.exchange,a.mic,a.currency].filter(Boolean).join(' · ')+identity)+
    (status.ok?'':' · '+status.reason)+'</small></button>';
  }).join(''):empty('Keine passenden Notierungen. Du kannst alle Angaben weiterhin manuell erfassen.'));
  area.querySelectorAll('[data-security]').forEach(button=>button.addEventListener('click',()=>{
   if(sequence!==lookupSequence)return;
   const entry=results[Number(button.dataset.security)],f=$('editorForm').elements;
   if(!entry)return;
   const check=listingCompatibility(entry,{isin:f.isin.value,currency:f.currency.value,price:f.price.value});
   if(!check.ok)return notify(check.reason,true);
   const warning=check.warning||!entry.isin?'Die Quelle bestätigt keine ISIN für diese Notierung. Bitte Wertpapieridentität, Handelsplatz und Währung selbst überprüfen.':'';
   if(!confirm('Diese Börsennotierung übernehmen?\n'+entry.name+'\n'+entry.symbol+' · '+entry.exchange+' · '+(entry.mic||'ohne MIC')+' · '+entry.currency+
    '\nISIN: '+(entry.isin||f.isin.value||'nicht bestätigt')+
    '\n\n'+(warning||'Nur die Identität der Börsennotierung übernehmen. Preise, Stückzahlen und Buchungen bleiben unverändert.')))return;
   // Populate listing identifiers only. Never import prices from a search result.
   f.symbol.value=entry.symbol;f.name.value=entry.name;
   if(entry.isin)f.isin.value=entry.isin;
   f.exchange.value=entry.exchange||'';f.mic.value=entry.mic||'';
   f.eodhdSymbol.value=entry.eodhdSymbol||'';
   if(entry.currency!==f.currency.value){
    if(Number(f.price.value)>0)return notify('Bitte Kurswährung und aktuellen Kurs zuerst manuell abstimmen.',true);
    f.currency.value=entry.currency;
    if(entry.currency!=='EUR'){f.fxRate.value='';notify('Kurswährung prüfen und EUR-Wechselkurs eingeben.',true);}
   }
   selectedEditorListing=Object.fromEntries(['symbol','currency','exchange','mic','isin'].map(key=>[key,f[key].value.trim().toUpperCase()]));
   selectedEditorListing.source=entry.isin?entry.source||lookup.provider:null;
   if(editor)editor.dirty=true;
   refreshPosForm();area.classList.add('hidden');
  }));
 }catch(e){
  if(sequence!==lookupSequence||!$('securityResults'))return;
  area.innerHTML=empty('Wertpapiersuche: '+String(e.message||e).slice(0,350));
 }
}
function listingReviewGaps(p){
 if(!['etf','stock','fund'].includes(p.kind))return {relevant:[],optional:[]};
 const relevant=[];
 if(!String(p.symbol||'').trim())relevant.push('Ticker/Symbol');
 if(!String(p.currency||'').trim())relevant.push('Kurswährung');
 if(!String(p.mic||'').trim()&&!String(p.exchange||'').trim())relevant.push('Handelsplatz oder MIC');
 const optional=!String(p.isin||'').trim()?['ISIN (optional)']:[];
 return {relevant,optional};
}
function unresolvedListings(){
 return valuationView().positions.filter(p=>{
  const gap=listingReviewGaps(p);
  return gap.relevant.length||gap.optional.length;
 });
}
function openListingReview(){
 if(!unresolvedListings().length)return;
 listingReviewOpen=!listingReviewOpen;
 listingReviewLimit=50;
 renderPositions();
}
// Wallet-import is deliberately separate from manual asset creation. The user
// reviews all discovered assets before anything is persisted.
let scannedWalletAssets=[];let scannedWalletKey='',walletScanGeneration=0;
const walletScanIdentity=(network,address,addressType='auto')=>network+'|'+address+'|'+(network==='btc-hd'?addressType:'');
function positionAccountContext(){
 return page==='positions'&&filter.startsWith('account:')?filter.slice('account:'.length):undefined;
}
function openWalletImport({accountId}={}){
 const explicit=model.accounts.find(account=>account.id===accountId&&account.type==='wallet');
 let preferredWallet=explicit?.id;
 scannedWalletAssets=[];scannedWalletKey='';walletScanGeneration++;
 const networks=NETWORKS.filter(n=>n.mode!=='manual').map(n=>[n.id,n.name+' · '+n.note]);
 const walletProviders=model.providers.filter(p=>p.type==='wallet');
 const otherProviders=model.providers.filter(p=>p.type!=='wallet');
 // Never attach a scan to the first of several existing wallet providers.
 const selectedProvider=explicit?.providerId||(accountId!==undefined?'':walletProviders.length===1?walletProviders[0].id:walletProviders.length?'':'__new__');
 const providers=(!selectedProvider?'<option value="">Wallet-Anbieter auswählen</option>':'')+
  '<option value="__new__"'+(selectedProvider==='__new__'?' selected':'')+'>+ Neue Wallet anlegen</option>'+
  (walletProviders.length?'<optgroup label="Wallet-Anbieter">'+options(walletProviders.map(p=>[p.id,p.name]),selectedProvider)+'</optgroup>':'')+
  (otherProviders.length?'<optgroup label="Andere Anbieter">'+options(otherProviders.map(p=>[p.id,p.name]),selectedProvider)+'</optgroup>':'');
 showDialog('Wallet scannen','NUR ÖFFENTLICHE DATEN',
  '<p class="dialog-intro">Lass FolioLab deine Coins anhand einer öffentlichen Adresse erkennen. Du verbindest kein Konto und gibst keine Zugriffsrechte frei.</p>'+
  '<label class="field"><span>Blockchain</span><select id="scanNetwork" name="network">'+options(networks,'1')+'</select></label>'+
  '<label class="field"><span>Öffentliche Wallet-Adresse</span><input name="address" id="scanAddress" required autocomplete="off" spellcheck="false" placeholder="0x…" aria-describedby="scanAddressHint"></label>'+
  '<p id="scanAddressHint" class="small-help">Kopiere die öffentliche Empfangsadresse deiner Wallet. Niemals Seed-Phrase oder privaten Schlüssel eingeben.</p>'+
  '<div class="field hidden" id="scanHdField"><label class="field"><span>Bitcoin-Adresstyp (optional)</span><select id="scanHdType" name="hdAddressType">'+
  options([['auto','Automatisch erkennen (Ledger: Native SegWit zuerst)'],['p2wpkh','Native SegWit (bc1q…)'],['p2sh-p2wpkh','Nested SegWit (3…)'],['p2pkh','Legacy (1…)']],'auto')+'</select></label></div>'+
  '<p id="hdPrivacyHint" class="small-help hidden">Bitcoin-HD: Bei einem xpub-Scan werden mehrere zusammengehörige Empfangs- und Wechselgeldadressen an einen öffentlichen Explorer gesendet. Dadurch können Adressen miteinander verknüpft werden. Taproot (bc1p) wird derzeit nicht unterstützt.</p>'+
  '<details class="advanced-apis wallet-staking-options" id="walletStakingOptions"><summary>Staking-Unterstützung prüfen (optional)</summary>'+
    '<p class="small-help">Hier erfährst du, welche Staking-Arten für die Netzwerksuche unterstützt werden. Diese Auswahl filtert den Scan nicht auf ein einzelnes Staking-Asset: Er zeigt alle vom jeweiligen Netzwerk unterstützten Guthaben.</p>'+
    '<label class="field"><span>Staking-Asset auswählen</span><select id="scanAsset" aria-describedby="scanAssetInfo">'+options([['','Keine Vorauswahl'],...STAKING_ASSETS.map(a=>[a.id,a.name+' ('+a.ticker+') · '+STAKING_MODES[a.mode]])],'')+'</select></label>'+
    '<p id="scanAssetInfo" class="small-help" role="status">Nicht alle Staking-Positionen sind anhand einer öffentlichen Adresse automatisch erkennbar.</p></details>'+
  '<div class="wallet-scan-action"><button class="btn primary" type="button" id="scanWalletButton">Coins suchen</button><p id="scanWalletStatus" class="small-help" role="status">Noch keine Suche gestartet.</p></div>'+
  '<button class="btn outline hidden" type="button" id="scanWalletHistory">Wallet-Historie öffnen</button>'+
  '<div id="walletScanResults" class="wallet-scan-results"></div>'+
  '<section id="scanSaveSettings" class="wallet-save-settings hidden"><h3>Wo möchtest du die Coins speichern?</h3>'+
    '<p class="small-help">Die gefundenen Coins werden unter dieser Wallet in FolioLab abgelegt. Du kannst auch einen vorhandenen Anbieter verwenden.</p>'+
    '<label class="field"><span>Wallet / Anbieter</span><select name="providerId" id="scanProvider">'+providers+'</select></label>'+
    field('Name der neuen Wallet','providerName','Meine Wallet','text','id="scanProviderName" maxlength="80"')+
    '<label class="field"><span>Wallet-Konto</span><select name="accountId" id="scanAccount"></select></label></section>'+
  '<details class="advanced-apis wallet-scan-help"><summary>Welche Coins und Staking-Arten werden erkannt?</summary>'+
    '<p class="small-help">Die Suche zeigt bestätigte öffentliche Guthaben. Unbekannte oder auffällige Tokens werden aus Sicherheitsgründen zunächst ausgeblendet. Einige Staking-Verträge, ETH-Validatoren, Vaults, Avalanche-P-Chain und externe NEAR-Pools erfordern eine manuelle Erfassung oder eigene Adapter. Natives SOL-Staking benötigt gegebenenfalls einen Solana-RPC (Mehr → Solana-Staking einrichten).</p>'+
    '<p class="small-help">Beim Suchen wird die öffentliche Adresse an den jeweiligen Blockchain-Dienst übertragen. Ein API-Schlüssel oder Login ist für die üblichen Netzwerke nicht nötig.</p></details>',
  async v=>{
   if(!scannedWalletAssets.length||scannedWalletKey!==walletScanIdentity(v.network,String(v.address).trim(),v.hdAddressType))throw Error('Bitte die aktuelle Adresse erneut scannen.');
   const chosen=[...$('walletScanResults').querySelectorAll('input[data-wallet-asset]:checked')].map(c=>scannedWalletAssets[Number(c.dataset.walletAsset)]).filter(Boolean);
   if(!chosen.length)throw Error('Bitte mindestens einen gefundenen Coin auswählen.');
   // Fail before changing the model if an ambiguous storage choice remains.
   if(!v.providerId||(v.providerId!=='__new__'&&!model.providers.some(p=>p.id===v.providerId)))throw Error('Bitte den Wallet-Anbieter auswählen.');
   if(!v.accountId||(v.accountId!=='__new__'&&!model.accounts.some(a=>a.id===v.accountId&&a.providerId===v.providerId)))throw Error('Bitte das Wallet-Konto auswählen.');
   const selectedKeys=new Set();
   for(const asset of chosen){
    const key=walletHoldingKey({enabled:true,chain:asset.chain,chainId:asset.chainId,address:String(v.address).trim(),contract:asset.contract||''});
    const matches=model.positions.filter(p=>walletHoldingKey(p.wallet)===key);
    if(selectedKeys.has(key)||matches.length>1||matches.some(p=>p.accountId!==v.accountId))throw Error('Diese konkrete Walletposition ist bereits erfasst. Bestehendes Konto verwenden; Historien werden nicht automatisch zusammengeführt.');
    selectedKeys.add(key);
   }
   const draft=structuredClone(model);
   let providerId=v.providerId;
   if(providerId==='__new__'){
    const provider=createProvider({name:v.providerName||'Meine Wallet',type:'wallet'});
    draft.providers.push(provider);providerId=provider.id;
   }
   let accountId=v.accountId;
   if(accountId==='__new__'){
    const account=createAccount({providerId,name:'Kryptowallet',type:'wallet'},draft);
    draft.accounts.push(account);accountId=account.id;
   }
   if(!draft.accounts.some(a=>a.id===accountId&&a.providerId===providerId))throw Error('Bitte ein gültiges Wallet-Konto auswählen.');
   let added=0,updated=0;
   for(const asset of chosen){
    const key=walletHoldingKey({enabled:true,chain:asset.chain,chainId:asset.chainId,address:String(v.address).trim(),contract:asset.contract||''});
    const existing=draft.positions.find(p=>walletHoldingKey(p.wallet)===key);
    if(existing){updateScannedWalletPosition(existing,asset,{model:draft});updated++;continue;}
    const position=createPosition({kind:'crypto',providerId,accountId,name:asset.name,symbol:asset.symbol,coinId:asset.coinId,quantity:asset.quantityExact??asset.quantity,price:asset.price||0,currency:'EUR',balanceObservedAt:new Date().toISOString(),wallet:{enabled:true,chain:asset.chain,address:String(v.address).trim(),contract:asset.contract||'',chainId:asset.chainId||1,decimals:asset.decimals,addressType:asset.addressType||v.hdAddressType||'auto'}},draft);
    draft.positions.push(position);added++;
   }
   if(added||updated){const previous=model;try{model=draft;await save();}catch(error){if(model===draft)model=previous;throw error;}go('positions');}
   notify(added+' neu · '+updated+' aktualisiert. Nicht erkannte Coins bleiben erhalten.');
  });
 $('saveDialog').disabled=true;
 $('saveDialog').textContent='Coins speichern';
 const updateSave=()=>{
  const count=$('walletScanResults').querySelectorAll('[data-wallet-asset]:checked').length;
  const providerId=$('scanProvider').value,accountId=$('scanAccount').value;
  const validProvider=providerId==='__new__'||model.providers.some(p=>p.id===providerId);
  const validAccount=accountId==='__new__'||model.accounts.some(a=>a.id===accountId&&a.providerId===providerId);
  $('saveDialog').disabled=!count||!scannedWalletKey||!validProvider||!validAccount;
  $('saveDialog').textContent=count?count+' Coin'+(count===1?'':'s')+' speichern':'Coins speichern';
 };
 const toggleNew=()=>{
  $('scanProviderName').parentElement.classList.toggle('hidden',$('scanProvider').value!=='__new__');
  const wallets=model.accounts.filter(a=>a.providerId===$('scanProvider').value&&a.type==='wallet');
  const selectedAccount=wallets.some(a=>a.id===preferredWallet)?preferredWallet:wallets.length===1?wallets[0].id:wallets.length||!$('scanProvider').value?'':'__new__';
  $('scanAccount').innerHTML=(!selectedAccount?'<option value="">Wallet-Konto auswählen</option>':'')+
   options([...wallets.map(a=>[a.id,a.name]),['__new__','+ Neues Wallet-Konto']],selectedAccount);
  updateSave();
 };
 $('scanProvider').addEventListener('change',()=>{preferredWallet=undefined;toggleNew();});$('scanAccount').addEventListener('change',updateSave);toggleNew();
 const updateHdHint=()=>{
  const network=$('scanNetwork').value,hd=network==='btc-hd';
  $('hdPrivacyHint').classList.toggle('hidden',!hd);
  $('scanHdField').classList.toggle('hidden',!hd);
  $('scanAddress').placeholder=hd?'xpub… / ypub… / zpub…':network==='btc'?'bc1… / 1… / 3…':network==='sol'?'Solana-Adresse':network==='xrp'?'r…':'0x… / öffentliche Adresse';
 };
 const historyPositions=()=>{
  const address=$('scanAddress').value.trim().toLowerCase();
  const network=$('scanNetwork').value;
  if(!['1','146','43114'].includes(network)||!/^0x[0-9a-f]{40}$/.test(address))return [];
  const matches=model.positions.filter(p=>{
   const w=p.wallet;
   if(!w?.enabled||w.address.toLowerCase()!==address)return false;
   if(network==='1')return ['evm','erc20'].includes(w.chain)&&Number(w.chainId||1)===1;
   return specialChainHistory(p)===(network==='146'?'sonic':'avalanche');
  });
  return new Set(matches.map(p=>p.accountId)).size===1?matches:[];
 };
 $('scanWalletHistory').onclick=()=>{
  const matches=historyPositions();
  if(!matches.length)return;
  const opener=dialogOpener;
  if(!closeDialog({force:true}))return;
  walletScanGeneration++;
  walletHistoryUI.open(matches[0].id,opener,matches.map(p=>p.id));
 };
 const resetWalletScan=()=>{
  const hadScan=$('scanWalletStatus').textContent!=='Noch keine Suche gestartet.';
  walletScanGeneration++;
  scannedWalletAssets=[];scannedWalletKey='';
  $('walletScanResults').innerHTML='';
  $('scanSaveSettings').classList.add('hidden');
  $('scanWalletStatus').textContent=hadScan?'Eingabe geändert – bitte erneut suchen.':'Noch keine Suche gestartet.';
  updateSave();
  const staking=lookupStakingAsset($('scanAsset').value);
  $('scanWalletButton').disabled=Boolean(staking&&!staking.scannerNetwork);
  $('scanWalletHistory').classList.toggle('hidden',!historyPositions().length);
 };
 $('scanNetwork').addEventListener('change',()=>{
  const addressWasEntered=Boolean($('scanAddress').value.trim());
  $('scanAddress').value='';
  resetWalletScan();$('scanAsset').value='';
  const name=NETWORKS.find(n=>n.id===$('scanNetwork').value);
  $('scanAssetInfo').textContent='Netzwerk manuell auf '+(name?.name||'Auswahl')+' gewechselt. Staking-Vorauswahl zurückgesetzt.'+
   (addressWasEntered?' Die bisherige Adresse wurde aus Sicherheitsgründen geleert; bitte die passende öffentliche Adresse erneut eingeben.':'')+
   (name?.note?' '+name.note:'');
  $('scanWalletButton').disabled=false;updateHdHint();
 });
 $('scanAsset').addEventListener('change',()=>{
  const selected=lookupStakingAsset($('scanAsset').value);
  resetWalletScan();
  if(!selected){
   $('scanAssetInfo').textContent='Die normale Suche zeigt alle vom Netzwerk unterstützten Guthaben – keine Auswahl eines einzelnen Assets.';
   $('scanWalletButton').disabled=false;return;
  }
  const supported=Boolean(selected.scannerNetwork);
  $('scanAssetInfo').textContent=STAKING_MODES[selected.mode]+': '+selected.note+
   (supported?' · Die Suche prüft alle vom Netzwerk unterstützten Guthaben, nicht nur '+selected.ticker+'.':
    ' · Kein automatischer Scan für dieses Staking-Asset. Erfasse den Bestand unter Positionen → Position hinzufügen manuell.');
  $('scanWalletButton').disabled=!supported;
  if(supported&&$('scanNetwork').value!==selected.scannerNetwork){
   const oldAddress=Boolean($('scanAddress').value.trim());
   $('scanNetwork').value=selected.scannerNetwork;
   $('scanAddress').value='';updateHdHint();
   const name=NETWORKS.find(n=>n.id===selected.scannerNetwork)?.name||selected.network;
   $('scanAssetInfo').textContent+=' · Netzwerk automatisch auf '+name+' umgestellt.'+
    (oldAddress?' Die bisherige Adresse wurde geleert; bitte die passende öffentliche Adresse erneut eingeben.':
     ' Bitte die öffentliche Adresse für dieses Netzwerk eingeben.');
  }
 });
 $('scanHdType').addEventListener('change',resetWalletScan);
 $('scanAddress').addEventListener('input',resetWalletScan);
 $('walletScanResults').addEventListener('change',updateSave);
 updateHdHint();
 $('scanWalletButton').addEventListener('click',scanWalletNow);
}
async function scanWalletNow(){
  const button=$('scanWalletButton'),status=$('scanWalletStatus'),area=$('walletScanResults');
  const network=$('scanNetwork').value,address=$('scanAddress').value.trim();
  if(!address){status.textContent='Bitte die öffentliche Wallet-Adresse eingeben.';return;}
  const scanGeneration=++walletScanGeneration;
  const scanKey=walletScanIdentity(network,address,$('scanHdType').value);
  button.disabled=true;status.textContent=network==='btc-hd'?'Scanne Bitcoin-Adressen …':'Suche vorhandene Coins …';area.innerHTML='';scannedWalletAssets=[];scannedWalletKey='';$('scanSaveSettings').classList.add('hidden');$('saveDialog').disabled=true;
  try{
    const assets=await getAdapter(network).discoverAssets(address,network==='btc-hd'?{...model.settings,hdAddressType:$('scanHdType').value}:model.settings);
    if(scanGeneration!==walletScanGeneration)return;
    if(!assets.length){status.textContent=assets.partial?'Teilscan unvollständig: '+(assets.warning||'Einige Wallet-Bestände konnten nicht geprüft werden.'):'Keine positiven Guthaben gefunden.';area.innerHTML=empty(assets.partial?'Keine bestätigten Positionen. Netzwerk-/Staking-Abfragen waren unvollständig.':'Keine Positionen gefunden. Prüfe Netzwerk und Adresse.');return;}
    // Fetch contract quotes without a key when possible. A quote error never blocks import.
    if(PUBLIC_EVM_NETWORKS[Number(network)]){
      try{
        const contracts=assets.filter(x=>x.contract).map(x=>x.contract);
        const quotes=await evmContractPrices(network,contracts,model.settings.coinGeckoKey);
        for(const a of assets)if(a.contract){const q=Number(quotes[a.contract.toLowerCase()]?.eur);if(q>0)a.price=q;}
      }catch(e){/* holdings are still valid without quotes */}
    }
    if(scanGeneration!==walletScanGeneration)return;
    const {visible,hidden}=partitionWalletAssets(assets);
    const displayed=visible.slice(0,150);
    const review=hidden.slice(0,Math.max(0,150-displayed.length));
    scannedWalletAssets=[...displayed,...review];
    scannedWalletKey=scanKey;
    const partial=assets.partial===true;
    const renderRow=(a,i,preselect=false,reason='')=>`<label class="wallet-scan-row"><input type="checkbox" data-wallet-asset="${i}" ${preselect&&i<80?'checked':''}><span class="wallet-scan-info"><strong>${esc(a.name)}</strong><small>${esc(a.symbol)} · ${esc(a.chain==='btc'||a.chain==='btc-hd'?'Bitcoin':a.chain==='xrp'||a.chain==='xrp-token'?'XRP Ledger':a.chain==='sol'||a.chain==='spl'?'Solana':a.chain==='sol-stake'?'Solana Staking':a.chain==='sonic-stake'?'Sonic Staking':a.chain.startsWith('cosmos')?'Cosmos Hub':a.chain==='hedera'?'Hedera':a.chain.startsWith('near')?'NEAR':PUBLIC_EVM_NETWORKS[a.chainId]?.name||'EVM')}${a.contract?' · '+esc(a.contract.slice(0,9))+'…':''}</small>${reason?`<small>${esc(reason)}</small>`:''}</span><span class="wallet-scan-money">${a.chain==='near'||a.chain==='near-locked'?exactQuantityLabel(a.quantityExact):quant(a.quantity)}${a.price?`<small>≈ ${money(a.price*a.quantity)}</small>`:'<small>Kurs offen</small>'}</span></label>`;
    const extra=hidden.length?
      `<details class="wallet-spam-review"><summary>${hidden.length} ausgeblendete Tokens prüfen</summary><p>Unbekannte, auffällige und sehr kleine Guthaben werden nicht automatisch übernommen. Einblenden und bei Bedarf einzeln auswählen.</p>${review.map((a,i)=>renderRow(a,displayed.length+i,false,walletTokenVisibility(a).reason)).join('')}${review.length<hidden.length?'<p>Vorschau auf maximal 150 Positionen begrenzt.</p>':''}</details>`:'';
    area.innerHTML=`<div class="wallet-scan-header"><strong>${displayed.length} Position${displayed.length===1?'':'en'} zur Auswahl</strong><span>${hidden.length?'Unbekannte Tokens ausgeblendet':'Zur Übernahme auswählen'}</span></div>`+
      displayed.map((a,i)=>renderRow(a,i,true)).join('')+
      (!displayed.length?empty('Keine automatisch vorgeschlagenen Positionen. Bei Bedarf ausgeblendete Tokens prüfen.'): '')+extra;
    status.textContent=(partial?'Teilweise erfolgreich: '+assets.warning:assets.warning|| (assets.length>150?'Vorschau auf maximal 150 Positionen begrenzt.':'Coins gefunden. Wähle die Bestände aus, die du speichern möchtest.'))+
      (hidden.length?' · '+hidden.length+' ungeprüfte oder auffällige Tokens ausgeblendet.':'');
    $('scanSaveSettings').classList.remove('hidden');
    area.dispatchEvent(new Event('change',{bubbles:true}));
  }catch(e){if(scanGeneration===walletScanGeneration){status.textContent='Suche fehlgeschlagen: '+e.message;area.innerHTML=empty('Bitte Netzwerk und Adresse prüfen. Du kannst die Position auch manuell hinzufügen.');}}
  finally{if(scanGeneration===walletScanGeneration)button.disabled=false;}
}
// Guard against doubling existing manual opening holdings with historical trades.
function flatexWouldDoubleCount(current,prepared,accountId){
 if(!accountId)return true;
 return prepared.parsed.rows.some(row=>current.positions.some(p=>p.accountId===accountId&&String(p.isin||'').toUpperCase()===row.position&&Number(p.quantityExact??p.quantity)>0&&!(current.journalEntries||[]).some(entry=>entry.postings?.some(post=>post.positionId===p.id))));
}
function showCSVAnalysis(inputs,total=inputs.reduce((n,f)=>n+(f.rows??0),0)){
 const recognized=inputs.filter(file=>!file.failed).length;
 $('csvAnalysisStatus').textContent=recognized+' von '+inputs.length+' Dateien erkannt · '+total+' Quellzeilen.';
 $('csvAnalysisResults').innerHTML=csvIntakeMarkup(inputs);
 showCSVIdentityReview($('csvAnalysisResults'),inputs,()=>model,()=>portfolioStore.revision);
}
function showCSVDepotReview(panel,inputs){
 panel.replaceChildren();
 try{mountDepotReview(panel,inputs,model,esc);}
 catch{panel.textContent='Optionale Depotbewertung nicht verfügbar. Buchungen separat prüfen.';}
}
// Both editors use this adapter for the entire lifetime of one selection.
// The provider controls never own a second file reader, dialog or submit handler.
function bindSharedCSVReview(importEditor,onAdd){
 const host=$('sharedImportHost'),current=()=>active&&editor===importEditor&&$('editDialog').open;
 let shared,active=false,generation=0,trackImportBatch=false;
 function toggle(enabled){
  active=enabled;host.hidden=!enabled;
  for(const [id,key] of [['csvFile','files'],['csvAnalysisStatus','files-status'],['csvCancelAnalysis','cancel-analysis'],['csvAnalysisResults','sources']]){
   const node=$(id);if(!node)continue;
   if(enabled)node.dataset.shared=key;else delete node.dataset.shared;
  }
 }
 function reset(){generation++;shared?.reset();toggle(false);$('csvDepotReview').replaceChildren();}
 function review(inputs,track){
  importEditor.submitBlocked=true;$('saveDialog').disabled=true;
  if(inputs.length>1){
   // Compare supplied IDs only. Provider validators own stored grouped executions.
   const conflict=selectedSourceConflict(inputs);
   if(conflict){
    $('csvReview').textContent='Keine Übernahme. '+inputs[conflict.fileIndex].name+', Zeile '+conflict.line+': Quell-ID mit abweichenden Angaben. Originalbelege abgleichen.';
    return;
   }
  }
  trackImportBatch=track;toggle(true);
  shared??=createSharedImportUI({host,filesStatus:$('csvAnalysisStatus'),onAdd,
   getModel:()=>model,getRevision:()=>portfolioStore.revision,assertCurrent:()=>portfolioStore.assertCurrent(),isActive:current,
   onReady:ready=>{if(current()){importEditor.submitBlocked=!ready;$('saveDialog').disabled=!ready;}},
   downloadBackup:()=>downloadBeforeImport('foliolab-vor-gemeinsamem-import.json',true,current)});
  $('saveDialog').hidden=false;$('saveDialog').textContent='Gesamten Import übernehmen';
  $('csvAnalysisStatus').textContent+=' Noch nichts gespeichert.';
  shared.review(inputs);
  if(track)showCSVDepotReview($('csvDepotReview'),inputs);
 }
 async function submit(){
  const token=generation,revision=portfolioStore.revision;
  try{
   const draft=await shared.candidate();
   if(!current()||token!==generation||revision!==portfolioStore.revision)throw Error('Importdialog geändert.');
   assertBookingWritable();
   $('dialogFields').inert=true;
   try{await saveBookingOperation(draft,'import',draft.bookings.length-model.bookings.length,'Gemeinsamen Import einmal atomar gespeichert. Offene Bereiche bleiben ungeklärt.',undefined,{trackImportBatch});}
   finally{$('dialogFields').inert=false;}
  }catch(error){if(token===generation&&current())shared.invalidate();throw error;}
 }
 return {get active(){return active;},review,submit,reset,invalidate:()=>shared?.invalidate()};
}
function openCSVImport({openPicker=false,files:initialFiles,exchange:exchangeOnly=false}={}){
 assertBookingWritable();
 if(!canOpenModal($('editDialog'))||($('editDialog').open&&editor))return;
 let exchange=exchangeOnly,depotBaseline;
 let standardDocuments=null,bookingCSV=null,generation=0,flatexStatement;
 const retained=new Set(),accountChoices=Object.create(null),transferChoices=Object.create(null),fiatCredits=Object.create(null);
 const description=exchange?'FolioLab-Buchungs-CSV mit Buchungen und Referenzen auswählen.':
  'Bis zu 6 CSV-Dateien, bei gemeinsam zuordenbaren Originalexporten verschiedener Anbieter bis zu '+CSV_MAX_FILES+' (je 2 MB, zusammen höchstens 5.000 Quellzeilen). Flatex, Bittr, Kraken, Bitpanda oder Ledger Live ablegen oder auswählen. Alternativ eine FolioLab-Buchungs-CSV auswählen.';
 showDialog(exchange?'FolioLab-Buchungen übernehmen':'CSV importieren','BUCHUNGEN',
  '<div id="csvFileDropZone"><label class="field"><span>'+description+'</span><input id="csvFile" type="file" accept=".csv,text/csv,text/plain" multiple></label></div>'+
  '<p id="csvAnalysisStatus" role="status"></p><div id="csvAnalysisResults"></div><div id="sharedImportHost" hidden></div>'+
  '<p id="csvReviewStatus" class="visually-hidden" role="status" aria-live="polite"></p><div id="csvReview"></div><div id="csvDepotReview"></div>',async()=>{
    if(shared.active)return shared.submit();
    const approved=bookingCSV;
    if(!approved)throw Error('Keine eindeutigen Vorgänge zur Übernahme.');
    try{
     await portfolioStore.assertCurrent();
     if(editor!==importEditor||bookingCSV!==approved)return false;
     if(approved.revision!==portfolioStore.revision||approved.baseline!==JSON.stringify(model)){
      showNativePreview('Datenstand aktualisiert. Bitte die Vorschau erneut prüfen.');
      return false;
     }
     assertBookingWritable();
     if(!exchange)assertCSVPlan(model,approved);
     $('dialogFields').inert=true;
     let operation;
     try{operation=await saveBookingOperation(approved.draft,'import',approved.count,'Import übernommen',undefined,{trackImportBatch:!exchange});}
     finally{$('dialogFields').inert=false;}
     closeDialog({force:true});
     // Keep the live region outside the modal available when its text changes.
     if(page==='bookings'){
      const status=$('bookingImportResult');
      status.classList.add('visually-hidden');
      status.textContent='Import übernommen. Du kannst den Import rückgängig machen.';
     }
     else showOperationUndo(operation);
     // Never wait for a provider to dismiss the dialog or commit the journal.
     void refreshCSVView();
     return false;
    }catch(error){
     if(!/anderen Tab/.test(String(error.message)))throw error;
     model=await portfolioStore.reload();
     otherTabChangedPortfolio=false;
     lastStorageError='';
     render();
     showNativePreview('Datenstand in einem anderen Tab geändert. Aktualisierte Vorschau bitte erneut prüfen.');
     return false;
    }
 });
 const importEditor=editor;
 let jointDocuments=[];
 const shared=bindSharedCSVReview(importEditor,extra=>read(extra,[],jointDocuments));
 importEditor.invalidateNativeSimulation=()=>shared.invalidate();
 importEditor.nativeCSVPreview=true;
 $('dialogFields').append($('dialogError'));
 const analysis=createCSVAnalysis((done,total)=>{
  if(editor!==importEditor||!$('editDialog').open)return;
  $('csvAnalysisStatus').textContent=done===total?'Buchungen und Salden werden lokal abgeglichen …':'Dateien werden lokal geprüft · '+done+' von '+total;
 });
 function reset(){
  generation++;analysis.cancel();exchange=exchangeOnly;
  shared.reset();jointDocuments=[];$('csvAnalysisResults').replaceChildren();
  importEditor.nativeCSVPreview=true;
  depotBaseline=null;
  standardDocuments=null;bookingCSV=null;flatexStatement=undefined;
  importEditor.submitBlocked=true;
  $('saveDialog').hidden=true;$('saveDialog').disabled=true;
  $('dialogError').classList.add('hidden');$('dialogError').textContent='';
  $('csvAnalysisStatus').textContent='';$('csvReview').replaceChildren();$('csvReviewStatus').textContent='';
  retained.clear();
  for(const choices of [accountChoices,transferChoices,fiatCredits])for(const key of Object.keys(choices))delete choices[key];
 }
 importEditor.cancelCSVAnalysis=()=>{
  generation++;analysis.cancel();shared.reset();jointDocuments=[];
  // Release File objects, handlers, account data and optional evidence on exit.
  if($('dialogFields').contains($('dialogError')))$('editorForm').insertBefore($('dialogError'),$('editorForm').querySelector('.dialog-footer'));
  $('dialogFields').replaceChildren();
 };
 reset();
 function showNativePreview(message='',prepared=null){
  // Invalidate the old approval even if replanning fails.
  bookingCSV=null;importEditor.submitBlocked=true;$('saveDialog').disabled=true;
  if(exchange){
   const result=previewBookingCSV(model,standardDocuments[0].document);
   bookingCSV=result.draft?{...result,count:result.bookings,revision:portfolioStore.revision,baseline:JSON.stringify(model)}:null;
   const label=bookingCSV?result.bookings+' Buchungen mit Referenzen zur Übernahme bereit.':'Alles bereits importiert · 0 Änderungen';
   $('csvReview').textContent=label;$('csvAnalysisStatus').textContent='';$('csvReviewStatus').textContent=[message,label].filter(Boolean).join(' ');
   importEditor.submitBlocked=!bookingCSV;$('saveDialog').hidden=!bookingCSV;$('saveDialog').disabled=!bookingCSV;
   $('saveDialog').textContent='Import übernehmen';return;
  }
  const plan=prepared??planBookingFileSelection(model,standardDocuments,{accounts:accountChoices,transfers:transferChoices,fiatCredits,flatexStatement});
  assertCSVPlan(model,plan);
  const result=nativeImportPreview(model,plan,standardDocuments,{retained,transfers:transferChoices,fiatCredits});
  const changed=plan.draft!==model;
  const panel=$('csvDepotReview');
  if(depotBaseline!==model){
   showCSVDepotReview(panel,standardDocuments);
   depotBaseline=model;
  }
  if(!changed&&!result.open&&!plan.findings.length&&!plan.reports.some(report=>report.operations?.openingIncluded||report.operations?.neutral)&&
     plan.bookingGroups.every(group=>group.status==='existing')&&plan.reports.some(report=>report.duplicates>0)){
   const status=$('bookingImportResult');
   status.classList.remove('visually-hidden');
   status.textContent='Alles bereits importiert · 0 Änderungen';
   // A known depot export can still be valued independently of the journal.
   if(!panel.querySelector('#depotPreview')){
    closeDialog({force:true});
    if(page!=='bookings')notify(status.textContent);
    return;
   }
   message=[message,status.textContent].filter(Boolean).join(' ');
  }
  $('csvAnalysisStatus').textContent=message;
  const expanded=$('csvReview').querySelector('[data-import-details]')?.open;
  $('csvReview').innerHTML=result.markup;
  if(expanded)$('csvReview').querySelector('[data-import-details]').open=true;
  $('csvReviewStatus').textContent=result.summary;
  bookingCSV=changed?{...plan,revision:portfolioStore.revision}:null;
  importEditor.submitBlocked=!changed;
  $('saveDialog').hidden=!changed;
  $('saveDialog').disabled=!changed;
  $('saveDialog').textContent='Importieren';
  $('csvReviewHeading').focus();
 }
 function reviseNativePreview(event){
  if(event.target.dataset.confirmRebooking&&flatexStatement&&standardDocuments&&!saving&&!editorSubmitting){
   const previous=flatexStatement;
   const rebookings=[...$('csvReview').querySelectorAll('[data-confirm-rebooking]:checked')].map(el=>el.dataset.confirmRebooking);
   flatexStatement={...previous,rebookings};
   try{showNativePreview();}
   catch(error){flatexStatement=previous;showNativePreview(error.message);}
   return;
  }
  const {importAccount,importTransfer,importRetain}=event.target.dataset;
  const bankKey=event.target.dataset.bankCredit;
  if(!standardDocuments||saving||editorSubmitting||![bankKey,importAccount,importTransfer,importRetain].some(Boolean))return;
  if(bankKey)transferChoices[bankKey]=event.target.value;
  if(importAccount)accountChoices[importAccount]=event.target.value;
  if(importTransfer)transferChoices[importTransfer]=event.target.value;
  if(importRetain){
   if(retained.has(importRetain))retained.delete(importRetain);else retained.add(importRetain);
  }
  try{showNativePreview();}
  catch(error){
   if(importAccount)delete accountChoices[importAccount];
   if(importTransfer)delete transferChoices[importTransfer];
   showNativePreview('Zuordnung konnte nicht geprüft werden. '+error.message);
  }
 }
 $('csvReview').addEventListener('change',reviseNativePreview);
 $('csvReview').addEventListener('click',event=>{
  if(event.target.matches('[data-check-statement],[data-remove-statement]')&&!saving&&!editorSubmitting){
   const box=event.target.closest('[data-depot-statement]');
   flatexStatement=event.target.hasAttribute('data-remove-statement')?undefined:{
    scope:box.dataset.depotStatement,date:box.querySelector('input[type=date]').value,
    rows:box.querySelector('textarea').value,confirmed:box.querySelector('input[type=checkbox]').checked};
   try{showNativePreview();}
   catch(error){
    flatexStatement=undefined;
    bookingCSV=null;importEditor.submitBlocked=true;$('saveDialog').disabled=true;
    box.querySelector('[role=alert]').textContent=error.message;
   }
   return;
  }
  if(event.target.dataset.importRetain)reviseNativePreview(event);
  const remove=event.target.dataset.removeBitpandaCredit;
  if(remove&&standardDocuments&&!saving&&!editorSubmitting){
   delete fiatCredits[remove];
   showNativePreview();
   return;
  }
  if(!event.target.matches('[data-check-bitpanda-credit]')||saving||editorSubmitting)return;
  const fieldset=event.target.closest('[data-bitpanda-credit]');
  const {bitpandaCredit,creditSource,creditWallet}=fieldset.dataset;
  fiatCredits[bitpandaCredit]={source:creditSource,positionId:creditWallet};
  for(const input of fieldset.querySelectorAll('[data-credit-field]'))
   fiatCredits[bitpandaCredit][input.dataset.creditField]=input.type==='checkbox'?input.checked:input.value;
  showNativePreview();
 });
 $('csvReview').addEventListener('input',event=>{
  if(!event.target.closest('[data-depot-statement]'))return;
  bookingCSV=null;importEditor.submitBlocked=true;$('saveDialog').disabled=true;
 });
 $('csvReview').addEventListener('keydown',event=>{
  if(event.key==='Enter'&&event.target.matches('[data-credit-field]'))event.preventDefault();
 });

 let selectedFiles=[],profiles=[];
 $('csvReview').addEventListener('change',event=>{
  if(!event.target.matches('[data-csv-profile-choice]')||saving||editorSubmitting)return;
  profiles[event.target.dataset.csvProfileChoice]=event.target.value;
  void read(selectedFiles,profiles);
 });
 async function read(files,choices=[],previous=[]){
  reset();
  selectedFiles=Array.from(files);profiles=choices;
  const version=generation;
  try{
   if(!files.length)return;
   if(exchangeOnly&&files.length!==1)throw Error('Bitte eine exportierte FolioLab-Buchungs-CSV auswählen.');
   if(previous.length+files.length>CSV_MAX_FILES)throw Error('Bitte 1 bis 20 CSV-Dateien auswählen.');
   const input=selectedFiles.map((file,i)=>({file,profileChoice:profiles[i]}));
   const result=await analysis.read(input,exchangeOnly||previous.length?null:model);
   if(version!==generation||editor!==importEditor||!$('editDialog').open||!result)return;
   if(previous.length||result.shared){
    const inputs=previous.length?previous.concat(result):result.documents;
    showCSVAnalysis(inputs);
    if(!canReviewSharedImport(inputs)){
     const failed=inputs.find(d=>d.failed),other=inputs.find(d=>!canReviewSharedImport([d]));
     if(failed)throw Error(failed.name+': '+failed.findings[0].message);
     throw Error(other?other.name+': Nur unterstützte Originalexporte gemeinsam auswählen.':'Insgesamt höchstens 5.000 Quellzeilen auswählen.');
    }
    jointDocuments=inputs;importEditor.nativeCSVPreview=false;
    shared.review(inputs,true);return;
   }
   const documents=exchangeOnly?result:result.documents;
   // The exchange adapter is valid only for a single, positively identified file.
   exchange=exchangeOnly||(documents.length===1&&documents[0].kind==='foliolab'&&!documents[0].failed);
   if(exchange){
    if(documents.length!==1||documents[0].failed||documents[0].kind!=='foliolab')throw Error('Bitte eine exportierte FolioLab-Buchungs-CSV auswählen.');
   }
   standardDocuments=documents;
   if(exchange)showNativePreview();
   else if(result.plan.baseline!==JSON.stringify(model))showNativePreview('Datenstand aktualisiert. Vorschau erneut prüfen.');
   else showNativePreview('',result.plan);
  }catch(error){
   if(version!==generation||editor!==importEditor||!$('editDialog').open)return;
   $('csvReview').textContent=error.message;$('csvReviewStatus').textContent=error.message;
   $('csvAnalysisStatus').textContent='';
  }
 }
 $('csvFile').onchange=event=>void read(event.target.files);
 onCSVFileDrop($('csvFileDropZone'),files=>void read(files));
 onCSVFileDrop($('sharedImportHost'),files=>void read(files));
 if(initialFiles)void read(initialFiles);else if(openPicker)$('csvFile').click();
}
function openDetailedCSVImport(){
 assertBookingWritable();
 let detailDocuments=[],bitcoinReview=false,sharedEdited=false;
 const positions=model.positions.filter(p=>!p.wallet?.enabled);
 let ledgerDocument=null,ledgerAssignments={},ledgerLimit=50,ledgerMode=false;
 let krakenDocument=null,krakenLimit=50,krakenMode=false,krakenInputs=[],krakenEconomics=null;
 let krakenComparison=null,krakenTradesLimit=50,droppedKrakenFiles=[];
 let bitpandaDocument=null,bitpandaLimit=50,bitpandaMode=false,bitpandaInputs=[],bitpandaEconomics=null;
 let flatexNativeDocuments=null,flatexNativeLimit=50,flatexNativeMode=false,nativeFileMode=false;
 let flatexNativeLinks=null,flatexNativeAmounts=null,flatexOrderLimit=20,flatexLegLimits={};
 let flatexSourceIdentities=null,flatexBindings={},flatexBindingLimit=20,flatexBindingStale=false,flatexBindingAction=0;
 let flatexSimulationMode='',flatexSimulation=null,flatexSimulationBusy=false,flatexSimulationStatus='';
 let flatexNativeAccepted=false,flatexNativeBackupBaseline=null;
 let flatexNetOpeningQuantities={},flatexNetExpectedClosing={},flatexNetClosingConfirmed=false;
 let flatexNetSelected=[],flatexNetOpeningDate='',flatexNetOpeningConfirmed=false,flatexNetLimit=20;
 const nativePreviewOptions=mode=>mode==='net-backfill'?{mode,selectedIds:[...flatexNetSelected],openingDate:flatexNetOpeningDate,openingConfirmed:flatexNetOpeningConfirmed,openingQuantities:{...flatexNetOpeningQuantities},expectedClosing:{...flatexNetExpectedClosing},closingConfirmed:flatexNetClosingConfirmed}:['net','net-remove','net-augment'].includes(mode)?{mode,selectedIds:[...flatexNetSelected],openingDate:flatexNetOpeningDate,openingConfirmed:flatexNetOpeningConfirmed}:{mode};
 const clearNativeApproval=()=>{flatexNativeAccepted=false;flatexNativeBackupBaseline=null;$('dialogError').textContent='';$('dialogError').classList.add('hidden');};
 // The storage baseline and the local input to the native simulation are distinct.
 let flatexProposal=null,flatexSimulationRevision;
 const nativeModel=()=>flatexProposal?.draft??model;
 const proposalCurrent=()=>!flatexProposal||flatexProposal.revision===portfolioStore.revision&&flatexProposal.baseline===JSON.stringify(model);
 const simulationCurrent=result=>proposalCurrent()&&flatexSimulationRevision===portfolioStore.revision&&result.preview.baseline===JSON.stringify(nativeModel());
 const simulateNative=mode=>{
  const result=prepareNativeFlatexPreview(nativeModel(),flatexNativeDocuments.map(f=>f.document),flatexBindings,nativePreviewOptions(mode));
  if(!flatexProposal||!result.eligible)return result;
  // Never attach an unused proposal to a different booking, withdrawal or backfill.
  const prior=new Set(model.bookings.map(b=>b.id));
  const used=new Set(result.preview.simulated.bookings.filter(b=>!prior.has(b.id)).flatMap(b=>[b.positionId,b.cashPositionId]));
  if(!['append','net'].includes(mode)||flatexProposal.draft.positions.slice(model.positions.length).some(p=>!used.has(p.id)))
   return {...result,eligible:false,preview:null,reason:'Nur neue, tatsächlich gebuchte Positionen dürfen zusammen mit einem Kontovorschlag übernommen werden. Bitte die Dateiauswahl prüfen.'};
  return result;
 };
 const nativeCommitReady=()=>Boolean(flatexSimulation?.eligible&&(flatexSimulation.preview.ready>0||flatexSimulation.preview.evidenceUpdates>0)&&!flatexSimulationBusy&&!flatexBindingStale&&!loadFailure&&!otherTabChangedPortfolio&&!saving&&!busy&&flatexNativeAccepted&&flatexNativeBackupBaseline===flatexSimulation.preview.baseline&&simulationCurrent(flatexSimulation));
 let selectionGeneration=0,parsed=null,positionOverrides={},fxRateOverrides={},skippedLines=[],brokerImport=null,brokerAccepted=false,brokerBackupDownloaded=false,backfillRequested=false,bankEURConfirmed=false;
 const sourceLineLabel=line=>{const row=brokerImport?.sourceRows?.[line-2];return row?row.file+', Zeile '+row.line:'Zeile '+(row?.line??line);};
 const selectedBrokerAccount=()=>brokerImport?($('csvBrokerAccount')?.value||''):'';
 const previewOptions=()=>({positionOverrides,fxRateOverrides,skippedLines,cashPositionId:$('csvCashPosition')?.value||'',allowedAccountId:selectedBrokerAccount()});
 const backfillCheck=()=>{
  const accountId=selectedBrokerAccount();
  if(!brokerImport||!accountId||!flatexWouldDoubleCount(model,brokerImport,accountId))return null;
  return prepareFlatexBackfillPreview(model,brokerImport,accountId,previewOptions());
 };
 const finalPreview=()=>{
  if(!backfillRequested){const preview=previewCSV(model,parsed,FLATEX_MAPPING,previewOptions());return brokerImport?invalidateUnverifiedFlatexBasis(preview,model):preview;}
  const checked=backfillCheck();
  if(!checked?.eligible)throw Error('Historische Rekonstruktion nicht zulässig: '+(checked?.reason||'Bestandsvergleich fehlt.'));
  return checked.preview;
 };
 const detailLabel='CSV-Dateien auswählen oder hier ablegen (bis zu '+CSV_MAX_FILES+' Dateien, je 2 MB). Insgesamt höchstens 5.000 Quellzeilen.';
 showDialog('Belege zuordnen','DATEN',
  '<p class="dialog-intro">Originalexporte werden automatisch erkannt. Hier prüfst du Belege für bestehende Konten und Depots. Für den Bitcoin-Abgleich brauchst du eine eigene verifizierte Wallet. Zum Erstimport wähle „Buchungen → CSV importieren“.</p>'+
  '<details id="csvFormatControls" class="advanced-apis"><summary>Bestimmte Prüfung wählen (optional)</summary>'+
  '<label class="field"><span>Importformat</span><select id="csvSource"><option value="preview">Originalexporte automatisch erkennen</option><option value="flatex">Flatex Österreich – Beta</option><option value="flatex-native">Flatex Originalformat – prüfen und übernehmen</option><option value="ledger">Ledger Live – Vorschau oder Wallet-Abgleich mit Bittr</option><option value="kraken">Kraken Ledger – Vorschau</option><option value="kraken-api">Kraken Ledger und Trades – lokaler CSV-/JSON-Abgleich</option><option value="bitpanda">Bitpanda – Buchungen prüfen</option></select></label></details>'+
   '<div id="csvFileDropZone"><div id="csvGeneralFiles"><label class="field"><span id="csvFileLabel">'+detailLabel+'</span><input id="csvFile" type="file" accept=".csv,text/csv,text/plain" multiple></label>'+
   '</div>'+
   '<div id="csvFlatexNativeFiles" class="hidden"><label class="field"><span>Depotumsätze</span><input id="csvFlatexDepot" type="file" accept=".csv,text/csv,text/plain" multiple></label><label class="field"><span>Kontoumsätze</span><input id="csvFlatexAccount" type="file" accept=".csv,text/csv,text/plain" multiple></label><p class="small-help">Einzeln oder gemeinsam, auch mehrere Teil-Dateien. Je Datei maximal 2 MB und 5.000 Datenzeilen, insgesamt 20 Dateien. Ausgewählte EUR-Depot-/Kontopaare sind nach Prüfung übernehmbar.</p></div></div>'+
   '<div id="krakenApiTradesFiles" hidden><label class="field"><span>TradesHistory-JSON oder Trades-CSV zum Abgleich (optional, max. 2 MB)</span><input id="krakenApiTradesFile" type="file" accept=".json,.csv,application/json,text/csv"></label>'+
   '<p class="small-help">JSON: eine gespeicherte Antwort oder eine geordnete Liste aus <code>cursor</code> und <code>response</code> je Seite. Der erste Cursor ist <code>null</code>. Beide Dateien werden nur lokal gelesen. Für die Übernahme aus einem lokalen Ledgers-Abruf mit <code>tools/kraken-ledgers.mjs</code> die vorbereitete kraken-local.csv unter „Kraken Ledger – Vorschau“ prüfen. Hier keine API-Schlüssel eingeben.</p></div>'+
   '<p id="csvAnalysisStatus" role="status"></p><button type="button" id="csvCancelAnalysis" class="btn outline" hidden>Analyse abbrechen</button><div id="csvAnalysisResults"></div>'+
   '<div id="sharedImportHost" hidden></div><div id="csvDepotReview"></div><div id="csvBrokerStatus" role="status"></div>'+
   '<button type="button" id="csvDownloadAudit" class="btn outline hidden">Flatex-Prüfbericht als CSV</button>'+
  '<div id="csvMapping"></div><p id="csvReviewStatus" class="visually-hidden" role="status" aria-live="polite"></p><div id="csvReview"></div>',
  async ()=>{
   if(shared.active)return shared.submit();
   if(bitcoinReview)throw Error('Bitte den Kauf direkt im Wallet-Abgleich prüfen.');
   if($('csvSource').value==='kraken-api')throw Error(krakenDocument?.kind==='kraken-ledger-preview'?'Der CSV-Abgleich bleibt eine lokale Vorschau ohne Übernahme.':'Kraken-API-Antworten bleiben eine lokale Vorschau ohne Übernahme.');
   if(flatexNativeMode){
    if(!nativeCommitReady())throw Error('Flatex-Originalformat bleibt ohne aktuelle Simulation, Backup und ausdrückliche Übernahmebestätigung eine lokale Vorschau.');
    const generation=selectionGeneration,action=flatexBindingAction,approved=flatexSimulation,mode=flatexSimulationMode;
    try{
     await portfolioStore.assertCurrent();
     if(editor!==importEditor||!$('editDialog').open||generation!==selectionGeneration||action!==flatexBindingAction||approved!==flatexSimulation||!nativeCommitReady())throw Error('Datenstand oder Übernahmebestätigung geändert. Bitte erneut simulieren.');
     const fresh=simulateNative(mode);
     if(!fresh.eligible||fresh.preview.baseline!==approved.preview.baseline||fresh.preview.ready!==approved.preview.ready||fresh.preview.duplicates!==approved.preview.duplicates||JSON.stringify(fresh.preview.rows)!==JSON.stringify(approved.preview.rows))throw Error('Stückhistorie stimmt nicht mehr zur bestätigten Simulation.');
     const draft=fresh.withdrawal?structuredClone(fresh.preview.simulated):structuredClone(nativeModel()),imported=fresh.withdrawal?{imported:fresh.preview.ready}:importCSV(draft,fresh.preview);
     $('dialogFields').inert=true;
     try{await saveBookingOperation(draft,fresh.withdrawal?'delete':'import',imported.imported,
      fresh.withdrawal?'Wirtschaftsgruppen zurückgenommen; Quellen und Wiederimportsperre erhalten.':imported.augmented?'Nettocash ergänzt · Stückzahl unverändert · Kosten bleiben unbekannt.':imported.imported+' Buchungen übernommen · Kosten bleiben ungeprüft.');}
     finally{$('dialogFields').inert=false;}
     return;
    }catch(error){
     if(editor===importEditor&&generation===selectionGeneration&&action===flatexBindingAction){clearNativeApproval();flatexSimulation=null;flatexSimulationStatus='Nicht gespeichert. Bitte erneut simulieren und bestätigen.';renderFlatexNative();}
     throw error;
    }
   }
   if(bitpandaMode){
    const approval=bitpandaEconomics?.approved();
    if(!approval)throw Error('Aktuelle Bitpanda-Zuordnung, Kontobewegungen und Endbestände bestätigen.');
    const generation=selectionGeneration,controller=bitpandaEconomics;
    await portfolioStore.assertCurrent();
    if(editor!==importEditor||generation!==selectionGeneration||controller!==bitpandaEconomics||JSON.stringify(controller.approved())!==JSON.stringify(approval))throw Error('Bitpanda-Auswahl oder Datenstand geändert. Erneut prüfen.');
    const draft=confirmBitpandaImport(model,bitpandaInputs,approval.assignments,approval);
    $('dialogFields').inert=true;
    try{await saveBookingOperation(draft,approval.operation==='withdraw'?'delete':'import',Math.abs(draft.bookings.length-model.bookings.length),
     'Geprüfte Bitpanda-Vorgänge atomar gespeichert. Ungeklärte Restvorgänge bleiben offen.');}
    catch(error){controller.resetApproval();throw error;}finally{$('dialogFields').inert=false;}
    return;
   }
   if(krakenMode){
    const approval=krakenEconomics?.approved();
    if(!approval)throw Error('Kraken Ledger bleibt ohne aktuelle Zuordnung, Saldenprüfung und ausdrückliche Bestätigung eine lokale Vorschau.');
    const generation=selectionGeneration,controller=krakenEconomics;
    await portfolioStore.assertCurrent();
    if(editor!==importEditor||generation!==selectionGeneration||controller!==krakenEconomics||!controller.approved())throw Error('Kraken-Auswahl oder Datenstand geändert. Erneut prüfen.');
    const draft=(approval.operation==='withdraw'?confirmKrakenWithdrawal:confirmKrakenImport)(model,krakenInputs,approval.assignments,approval);
    $('dialogFields').inert=true;
    try{await saveBookingOperation(draft,approval.operation==='withdraw'?'delete':'import',Math.abs(draft.bookings.length-model.bookings.length),
     approval.operation==='withdraw'?'Kraken-Gruppe vollständig zurückgenommen. Quellenbeleg und Wiederimportsperre gespeichert.':'Geprüfte Kraken-Gruppen atomar gespeichert. Ungeklärte Restgruppen bleiben offen.');}
    catch(error){controller.resetApproval();throw error;}finally{$('dialogFields').inert=false;}
    return;
   }
   if(ledgerMode)throw Error('Ledger Live bleibt eine lokale Vorschau. Ohne belegte Ereignis-, Gebühren- und Eigentumszuordnung ist keine Übernahme zulässig.');
   if(!parsed)throw Error('Bitte zuerst eine CSV-Datei auswählen.');
    if(brokerImport){
     if(brokerImport.issues.some(x=>x.code==='invalid'||x.code==='ambiguous-duplicate'))throw Error('Flatex: fehlerhafte oder nicht eindeutig identifizierbare Vorgänge prüfen.');
     if(!brokerAccepted)throw Error('Bitte den vorläufigen Flatex-Import und die nicht unterstützten Vorgänge ausdrücklich bestätigen.');
     if(!brokerBackupDownloaded)throw Error('Vor dem Flatex-Import bitte ein lokales Backup herunterladen.');
     if(!selectedBrokerAccount())throw Error('Bitte ein bestehendes Flatex-Depot zuordnen.');
     if(brokerImport.depotIdentifiers.length>1)throw Error('Mehrere Flatex-Depotnummern in derselben Auswahl: bitte pro Depot getrennt importieren.');
     if(flatexWouldDoubleCount(model,brokerImport,selectedBrokerAccount())&&!backfillRequested)throw Error('Historische Käufe und bestehende Anfangsbestände müssen vor dem Import abgeglichen werden.');
    }
   const result=finalPreview();
   if(result.issues.length)throw Error('Bitte die '+result.issues.length+' noch ungeklärten Buchungen prüfen oder ausdrücklich überspringen.');
   if(!result.ready)throw Error('Keine neuen Buchungen zum Import vorhanden.');
   const draft=structuredClone(model),imported=importCSV(draft,result);

   await saveBookingOperation(draft,'import',imported.imported,
    imported.imported+' Buchungen importiert · '+imported.duplicates+' Dubletten übersprungen'+(result.skipped?' · '+result.skipped+' bewusst ausgelassen':'')+'.');
  });
 const importEditor=editor;
 $('saveDialog').disabled=true;$('saveDialog').textContent='Übernehmen';
 const shared=bindSharedCSVReview(importEditor,extra=>chooseCSV(extra,detailDocuments));
 $('sharedImportHost').addEventListener('input',()=>{sharedEdited=true;});
 const syncFileInputs=()=>{
  const native=$('csvSource').value==='flatex-native';
  if(native!==nativeFileMode){$('csvFile').value='';$('csvFlatexDepot').value='';$('csvFlatexAccount').value='';nativeFileMode=native;}
  const api=$('csvSource').value==='kraken-api',file=$('csvFile');
  if(file.multiple===api){file.value='';$('krakenApiTradesFile').value='';droppedKrakenFiles=[];}
  file.multiple=!api;
  file.accept=api?'.csv,.json,text/csv,application/json':'.csv,text/csv,text/plain';
  $('csvFileLabel').textContent=api?'Kraken-Hauptbuch als CSV oder Ledgers-Antwort als JSON auswählen oder hier ablegen (max. 2 MB)':
   detailLabel;
  $('krakenApiTradesFiles').hidden=!api;
  $('csvGeneralFiles').classList.toggle('hidden',native);
  $('csvFlatexNativeFiles').classList.toggle('hidden',!native);
 };
 const review=(returnTo=null)=>{
  if(!parsed)return;
  try{
   const result=finalPreview();
   const needsMatch=m=>/^Anlage fehlt|^Anlage nicht eindeutig/.test(m);
   const summary=csvPreviewSummary(model,result);
   const impact='<details class="advanced-apis"><summary>Auswirkung und Datenabdeckung prüfen</summary><p class="small-help">'+summary.conflicts+' Konflikte · '+summary.unresolved+' ungeklärt · '+(summary.coverage.from?esc(summary.coverage.from+' bis '+summary.coverage.to):'Keine neuen Ereignisdaten')+'</p><p class="small-help">'+esc(summary.historyNote)+'</p>'+summary.impacts.map(p=>'<div class="history-sub">'+esc(p.name)+' · '+esc(model.accounts.find(a=>a.id===p.accountId)?.name||'Konto')+': '+esc(p.beforeExact)+' → '+esc(p.afterExact)+(p.kind==='cash'?' '+esc(p.currency):' Stück')+'</div>').join('')+'</details>';
   const status='<div class="csv-import-summary"><strong>'+result.ready+' bereit · '+result.duplicates+' bereits vorhanden · '+result.issues.length+' zu prüfen'+(result.skipped?' · '+result.skipped+' übersprungen':'')+'</strong></div>';
   const backfill=backfillCheck();
   $('csvReviewStatus').textContent=result.ready+' bereit, '+result.duplicates+' bereits vorhanden, '+result.issues.length+' zu prüfen'+(result.skipped?', '+result.skipped+' übersprungen':'')+'.';
   if(brokerImport&&$('csvBrokerSettlement')){
    const accountId=selectedBrokerAccount();
    if(!accountId)$('csvBrokerSettlement').textContent='Abrechnungsabgleich: bitte zuerst das Flatex-Depot wählen.';
    else{
     const amounts=auditFlatexSettlementAmounts(brokerImport,model,accountId,{accountAmountsEUR:bankEURConfirmed});
     const sum=amounts.counts;
     const cashStatement=auditFlatexCashStatements(brokerImport,{accountAmountsEUR:bankEURConfirmed});
     const availableCash=flatexCashAccountChoices(model,accountId);
     const warn=amounts.distinctAccountIdentifiers.length>1?
      '<p class="small-help">Mehrere Kontoreferenzen im Export erkannt: '+amounts.distinctAccountIdentifiers.length+'. Kontoumsätze bleiben strikt voneinander getrennt.</p>':'';
     $('csvBrokerSettlement').innerHTML='<details class="advanced-apis"><summary>Abrechnungsbeträge vergleichen ('+amounts.entries.length+' mögliche Paare)</summary>'+
      '<p class="small-help">'+esc(amounts.note)+'</p>'+
      '<p>'+sum.equal+' brutto gleich · '+sum.unexplained+' ungeklärte Differenz · '+sum.pending+' ohne EUR-Abgleich · '+sum.ambiguous+' mehrdeutig · '+sum.unpairedCash+' weitere nicht zugeordnete Kontoumsätze.</p>'+warn+
      amounts.entries.slice(0,40).map(entry=>
        '<div class="history-sub">'+esc(entry.date+' · '+entry.isin+' · '+entry.kind)+
        ' · '+esc(entry.evidence)+
        (entry.grossExact!==null?' · Brutto '+esc(entry.grossExact)+' EUR · Kontoumsatz '+esc(entry.cashExact)+' EUR · Differenz '+esc(entry.differenceExact)+' EUR':'')+
        '<p class="small-help">'+esc(entry.message)+'</p></div>').join('')+
      (amounts.entries.length>40?'<p class="small-help">Weitere Buchungen separat prüfen.</p>':'')+'</details>'+
      '<details class="advanced-apis"><summary>Kontoumsätze nach CSV-Kontoreferenz ('+cashStatement.groups.length+' Gruppen)</summary>'+
      '<p class="small-help">'+esc(cashStatement.note)+'</p>'+
      '<p class="small-help">'+availableCash.length+' mögliche manuelle EUR-Guthabenposition(en) desselben Flatex-Anbieters vorhanden. Eine Kontoreferenz im Export wird keinem FolioLab-Guthaben automatisch zugeordnet.</p>'+
      (cashStatement.issues.length?'<p class="small-help">'+cashStatement.issues.length+' Kontozeilen nicht eindeutig auswertbar.</p>':'')+
      cashStatement.groups.slice(0,25).map(g=>
       '<div class="history-sub">'+esc(g.reference)+' · '+g.count+' Zeilen · '+esc(g.earliest)+' bis '+esc(g.latest)+
       (g.netExact==null?' · EUR-Währung noch nicht bestätigt':
        ' · Zuflüsse '+esc(g.inflowsExact)+' EUR · Abflüsse '+esc(g.outflowsExact)+' EUR · Netto '+esc(g.netExact)+' EUR')+
       '<p class="small-help">'+Object.entries(g.kinds).map(([k,n])=>esc(k)+': '+n).join(' · ')+'</p></div>').join('')+
      (cashStatement.groups.length>25?'<p class="small-help">Weitere CSV-Kontoreferenzen getrennt prüfen.</p>':'')+'</details>';
    }
   }
   if(brokerImport&&$('csvBrokerReconcile')){
    const accountId=selectedBrokerAccount();
    if(!accountId)$('csvBrokerReconcile').textContent='Wähle das passende Flatex-Depot, um den rechnerischen Bestandsabgleich anzuzeigen.';
    else{
     const reconciled=reconcileFlatexPositions(brokerImport,model,accountId);
     $('csvBrokerReconcile').innerHTML='<details class="advanced-apis"><summary>Rechnerischer Bestandsvergleich ('+reconciled.results.length+' ISINs)</summary>'+
       '<p class="small-help">'+esc(reconciled.note)+'</p>'+
       reconciled.results.slice(0,50).map(x=>'<div class="history-sub">'+esc(x.name)+': '+esc(x.netQuantityExact)+' Netto-Stück laut CSV · '+(x.currentQuantityExact==null?'nicht im Depot hinterlegt':esc(x.currentQuantityExact)+' aktuell erfasst')+' · '+esc(({'arithmetically-aligned':'rechnerisch gleich','opening-review':'Anfangsbestand prüfen','unmatched':'Position zuordnen','inconsistent':'Historie widersprüchlich','ambiguous':'mehrdeutige ISIN'})[x.status]||x.status)+'</div>').join('')+
       (reconciled.results.length>50?'<p class="small-help">Weitere Positionen im Depot gesondert prüfen.</p>':'')+'</details>'+
       (backfill?.eligible?'<label class="csv-skip"><input id="csvBackfill" type="checkbox"'+(backfillRequested?' checked':'')+'> Historische Käufe und Verkäufe statt bisheriger Anfangsmengen übernehmen (Bestand unverändert)</label><p class="small-help">'+esc(backfill.note)+'</p>':
        backfill?'<p class="small-help">Historische Übernahme gesperrt: '+esc(backfill.reason)+'</p>':'');
     $('csvBackfill')?.addEventListener('change',e=>{backfillRequested=e.target.checked;review();});
    }
   }
   const errors=result.rows.filter(x=>x.status==='error');
   const detail=errors.map(x=>{
    const unmatched=needsMatch(x.message);
    const fxMissing=/Historischer Wechselkurs fehlt/.test(x.message);
    const fxField=fxMissing?'<label class="field"><span>Abgerechneter EUR-Wechselkurs (Handelswährung × Kurs)</span><input type="text" inputmode="decimal" aria-label="'+esc(sourceLineLabel(x.line))+': historischer Wechselkurs" data-csv-fx="'+x.line+'" value="'+esc(fxRateOverrides[x.line]||'')+'" placeholder="z. B. 0,92"></label>':'';
    const select=unmatched?'<label class="field"><span>Passende Anlage</span><select aria-label="'+esc(sourceLineLabel(x.line))+': passende Anlage" data-csv-assign="'+x.line+'">'+
      options([['','Bitte auswählen'],...positions.filter(p=>!brokerImport||p.accountId===selectedBrokerAccount()).map(p=>[p.id,(p.kind==='cash'?bookingPositionLabel(p):p.name)+(p.isin?' · '+p.isin:p.symbol?' · '+p.symbol:'')])],positionOverrides[x.line]||'')+
      '</select></label>':'';
    return '<div class="csv-review-row"><strong>'+esc(sourceLineLabel(x.line))+'</strong><p>'+esc(x.message)+'</p>'+select+fxField+
      '<label class="csv-skip"><input type="checkbox" aria-label="'+esc(sourceLineLabel(x.line))+' überspringen" data-csv-skip="'+x.line+'"'+(skippedLines.includes(x.line)?' checked':'')+'> Diese Buchung überspringen</label></div>';
   }).join('');
   const examples=result.rows.filter(x=>x.status==='ready').slice(0,5).map(x=>
     '<div class="history-sub">'+esc(sourceLineLabel(x.line))+' · '+esc(x.row.date+' · '+x.row.type+' · '+x.row.quantity)+'</div>').join('');
   const skipped=result.rows.filter(x=>x.status==='skipped').map(x=>
    '<div class="csv-review-row"><strong>'+esc(sourceLineLabel(x.line))+' wird übersprungen</strong><label class="csv-skip"><input type="checkbox" aria-label="'+esc(sourceLineLabel(x.line))+' weiterhin auslassen" data-csv-skip="'+x.line+'" checked> Weiterhin auslassen</label></div>').join('');
   $('csvReview').innerHTML='<div class="csv-import-review"><h3 id="csvReviewHeading" tabindex="-1">Buchungen prüfen</h3>'+status+impact+
    (errors.length?'<p class="small-help">Unklare Anlagen werden niemals automatisch einer anderen Position zugeordnet.</p>'+detail:'<p class="small-help">Alle übrigen Buchungen sind zugeordnet.</p>')+skipped+
    (examples?'<details class="advanced-apis"><summary>Beispielbuchungen ansehen</summary>'+examples+'</details>':'')+'</div>';
   $('csvReview').querySelectorAll('[data-csv-assign]').forEach(el=>el.addEventListener('change',()=>{
    if(el.value)positionOverrides[Number(el.dataset.csvAssign)]=el.value;else delete positionOverrides[Number(el.dataset.csvAssign)];
    review({kind:'assign',line:Number(el.dataset.csvAssign)});
   }));
   $('csvReview').querySelectorAll('[data-csv-fx]').forEach(el=>el.addEventListener('change',()=>{fxRateOverrides[Number(el.dataset.csvFx)]=el.value.trim();review({kind:'fx',line:Number(el.dataset.csvFx)});}));
   $('csvReview').querySelectorAll('[data-csv-skip]').forEach(el=>el.addEventListener('change',()=>{
    const line=Number(el.dataset.csvSkip);
    if(el.checked){if(!skippedLines.includes(line))skippedLines.push(line);}
    else skippedLines=skippedLines.filter(x=>x!==line);
    review({kind:'skip',line});
   }));
   if(returnTo){
    const field=$('csvReview').querySelector('[data-csv-'+returnTo.kind+'="'+returnTo.line+'"]');
    (field||$('csvReviewHeading')).focus({preventScroll:true});
   }
   const invalid=brokerImport?.issues.some(x=>x.code==='invalid'||x.code==='ambiguous-duplicate');
    const missingAcknowledgement=brokerImport&&(!brokerAccepted||!brokerBackupDownloaded);
    const accountId=selectedBrokerAccount();
    const wouldDoubleCount=brokerImport&&flatexWouldDoubleCount(model,brokerImport,accountId)&&!backfillRequested;
    const multipleDepots=brokerImport&&brokerImport.depotIdentifiers.length>1;
    $('saveDialog').disabled=Boolean(result.issues.length)||result.ready===0||Boolean(invalid)||Boolean(missingAcknowledgement)||Boolean(wouldDoubleCount)||Boolean(multipleDepots)||Boolean(brokerImport&&!accountId);
    if(wouldDoubleCount&&accountId)$('csvReview').insertAdjacentHTML('beforeend','<p class="small-help">Historische Käufe und vorhandene Bestände würden doppelt zählen. Nur nach erfolgreich geprüftem Mengenabgleich und ausdrücklicher Zustimmung übernehmbar.</p>');
    if(multipleDepots)$('csvReview').insertAdjacentHTML('beforeend','<p class="small-help">Mehrere Flatex-Depots erkannt: bitte die CSV-Dateien getrennt pro Depot importieren.</p>');
   $('saveDialog').textContent=result.ready?result.ready+' Buchung'+(result.ready===1?'':'en')+' importieren':'Buchungen importieren';
  }catch(error){$('csvReview').textContent='Importprüfung: '+error.message;$('csvReviewStatus').textContent='Importprüfung fehlgeschlagen.';$('saveDialog').disabled=true;}
 };
 const renderLedger=(focusScope=null)=>{
  const preview=previewLedgerLive(model,ledgerDocument,ledgerAssignments,walletHistoryUI.hasEthereumConflict),markup=ledgerLiveMarkup(model,preview,{limit:ledgerLimit});
  importEditor.submitBlocked=true;
  $('csvBrokerStatus').textContent='Ledger-Live-Export erkannt. Übernahme bleibt gesperrt.';
  $('csvMapping').innerHTML=markup.mapping;$('csvReview').innerHTML=markup.review;$('csvReviewStatus').textContent=markup.status;
  $('saveDialog').disabled=true;$('saveDialog').textContent='Nur Vorschau';
  $('csvMapping').querySelectorAll('[data-ledger-scope]').forEach(select=>select.addEventListener('change',()=>{
   try{ledgerAssignments={...ledgerAssignments,[select.dataset.ledgerScope]:select.value};renderLedger(select.dataset.ledgerScope);}catch(error){$('csvReview').textContent='Ledger-Zuordnung nicht prüfbar: '+error.message;$('saveDialog').disabled=true;}
  }));
  $('ledgerShowMore')?.addEventListener('click',()=>{ledgerLimit+=50;renderLedger();$('csvReview').querySelectorAll('details')[Math.max(0,ledgerLimit-50)]?.querySelector('summary')?.focus();});
  if(focusScope)$('csvMapping').querySelector('[data-ledger-scope="'+focusScope+'"]')?.focus({preventScroll:true});
 };
 const renderKrakenTrades=()=>{
  const host=$('csvKrakenTrades');
  host.innerHTML=krakenTradesComparisonMarkup(krakenComparison,krakenTradesLimit);
  $('krakenTradesShowMore')?.addEventListener('click',()=>{
   const previous=krakenTradesLimit;krakenTradesLimit+=50;renderKrakenTrades();
   host.querySelectorAll('.performance-details')[previous]?.querySelector('summary')?.focus();
  });
 };
 const renderKraken=()=>{
  const comparisonOnly=$('csvSource').value==='kraken-api';
  const api=krakenDocument.kind==='kraken-ledger-api-preview';
  importEditor.submitBlocked=true;
  $('csvBrokerStatus').textContent=api?'':'Kraken-Ledger-Export erkannt. Übernahme bleibt gesperrt.';
  $('csvMapping').innerHTML='';
  if(!$('csvKrakenDocument')){
   $('csvReview').innerHTML='<div id="csvKrakenDocument"></div>'+(comparisonOnly?'<div id="csvKrakenTrades"></div>':'<div id="csvKrakenEconomic"></div>');
   if(krakenComparison)renderKrakenTrades();
  }
  $('csvKrakenDocument').innerHTML=krakenLedgerMarkup(krakenDocument,{limit:krakenLimit,comparison:krakenComparison});
  if(!comparisonOnly&&!krakenEconomics)krakenEconomics=createKrakenImportUI({host:$('csvKrakenEconomic'),inputs:krakenInputs,getModel:()=>model,onApproval:ready=>{importEditor.submitBlocked=!ready;$('saveDialog').disabled=!ready;$('saveDialog').textContent=ready?'Geprüfte Änderungen übernehmen':'Nur Vorschau';}});
  $('csvReviewStatus').textContent=(api?'Kraken Ledger API: ':'Kraken Ledger: ')+krakenDocument.rows.length+' Zeilen, nur lokale Vorschau.';
  const ready=Boolean(krakenEconomics?.approved());importEditor.submitBlocked=!ready;$('saveDialog').disabled=!ready;$('saveDialog').textContent=ready?'Geprüfte Änderungen übernehmen':'Nur Vorschau';
  $('krakenShowMore')?.addEventListener('click',()=>{const previous=krakenLimit;krakenLimit+=50;renderKraken();$('csvKrakenDocument').querySelectorAll('.performance-details')[previous]?.querySelector('summary')?.focus();});
 };
 const renderBitpanda=()=>{
  importEditor.submitBlocked=true;
  $('csvBrokerStatus').textContent='Bitpanda-Export erkannt. Zuordnung, Kontobewegungen und Endbestände prüfen.';
  $('csvMapping').innerHTML='';
  if(!$('csvBitpandaDocument'))$('csvReview').innerHTML='<div id="csvBitpandaDocument"></div><div id="csvBitpandaEconomic"></div>';
  $('csvBitpandaDocument').innerHTML=bitpandaMarkup(bitpandaDocument,{limit:bitpandaLimit});
  if(!bitpandaEconomics)bitpandaEconomics=createBitpandaImportUI({host:$('csvBitpandaEconomic'),inputs:bitpandaInputs,getModel:()=>model,onApproval:ready=>{importEditor.submitBlocked=!ready;$('saveDialog').disabled=!ready;$('saveDialog').textContent=ready?'Geprüfte Änderungen übernehmen':'Nur Vorschau';$('csvBrokerStatus').textContent=ready?'Bitpanda-Auswahl geprüft und bestätigt. Übernahme ist bereit.':'Bitpanda: Zuordnung, Kontobewegungen und Endbestände prüfen und bestätigen.';}});
  $('csvReviewStatus').textContent='Bitpanda: '+bitpandaDocument.rows.length+' Quellzeilen. Noch nichts gespeichert.';
  const ready=Boolean(bitpandaEconomics?.approved());importEditor.submitBlocked=!ready;$('saveDialog').disabled=!ready;$('saveDialog').textContent=ready?'Geprüfte Änderungen übernehmen':'Nur Vorschau';
  $('bitpandaShowMore')?.addEventListener('click',()=>{const previous=bitpandaLimit;bitpandaLimit+=50;renderBitpanda();$('csvReview').querySelectorAll('.performance-details')[previous]?.querySelector('summary')?.focus();});
 };
 const renderFlatexNative=()=>{
  importEditor.submitBlocked=true;
  const opened=[...$('csvReview').querySelectorAll('details[id][open]')].map(e=>e.id);
  const count=flatexNativeDocuments.reduce((n,f)=>n+f.document.rows.length,0);
  const reviewModel=nativeModel();
  const staging=reviewNativeFlatexBindings(reviewModel,flatexSourceIdentities,flatexBindings,{stale:flatexBindingStale||Boolean(loadFailure)||otherTabChangedPortfolio||!proposalCurrent()});
  if(staging.stale){flatexSimulation=null;clearNativeApproval();flatexSimulationStatus='Datenstand geändert – neu laden.';}
  $('csvBrokerStatus').textContent='Flatex-Originalformat erkannt. Stückhistorie vor jeder Übernahme vollständig prüfen.';
  $('csvMapping').innerHTML='';$('csvReview').innerHTML=flatexNativeMarkup(flatexNativeDocuments,{limit:flatexNativeLimit,orderLinks:flatexNativeLinks,orderLimit:flatexOrderLimit,legLimits:flatexLegLimits,staging,bindingLimit:flatexBindingLimit,amountAudit:flatexNativeAmounts});
  $('flatexNativeBindings').insertAdjacentHTML('beforebegin',flatexNativeSourceContextMarkup(flatexNativeDocuments,{disabled:staging.stale}));
  if(flatexProposal&&!staging.stale){
   const names=reviewModel.accounts.slice(model.accounts.length).map(a=>esc(a.name)).join(', ');
   $('flatexNativeBindings').insertAdjacentHTML('beforebegin','<p role="status" id="flatexProposedAccounts">Vorgeschlagen: '+names+'. Anfangsmenge der neuen Positionen: 0. Erst mit den geprüften Buchungen gespeichert.</p>');
  }
  if(!staging.stale){
   const noAccount=context=>!context.options.some(option=>context.sourceType==='depot'||
    reviewModel.accounts.some(account=>account.id===option.id&&account.type!=='securities')||
    reviewModel.positions.some(position=>position.accountId===option.id&&position.kind==='cash'));
   const missing=new Map(staging.contexts.filter(context=>context.sourceId&&noAccount(context)).map(context=>[context.sourceType,context]));
   if(missing.size){
    const providers=reviewModel.providers.filter(p=>/flatex/i.test(p.name)),generation=selectionGeneration;
    $('flatexNativeBindings').insertAdjacentHTML('beforebegin','<div class="csv-targets">'+[...missing.keys()].map(type=>{
     const title=type==='depot'?'Flatex-Depot':'Flatex-Verrechnungskonto';
     return '<div class="dialog-group" data-csv-new-account="'+type+'">'+
      (providers.length>1?'<label class="field"><span>Anbieter</span><select>'+options([['','Anbieter wählen'],...providers.map(p=>[p.id,p.name])],'')+'</select></label>':'')+
      field('Name für das '+(type==='depot'?'Depot':'Verrechnungskonto'),'new-flatex-'+type,type==='depot'?'Depot':'Verrechnungskonto','text','maxlength="100"')+
      '<button type="button" class="btn outline" data-csv-create-flatex="'+type+'">'+title+' vorschlagen</button></div>';
    }).join('')+'</div>');
    $('csvReview').querySelectorAll('[data-csv-create-flatex]').forEach(button=>button.onclick=()=>{
     const type=button.dataset.csvCreateFlatex,form=button.closest('[data-csv-new-account]');
     if(!button.isConnected||generation!==selectionGeneration||editor!==importEditor||!$('editDialog').open||editorSubmitting||flatexSimulationBusy)return;
     try{
      assertBookingWritable();
      if(!proposalCurrent())throw Error('Datenstand geändert. Bitte Dateien erneut auswählen.');
      const contexts=staging.contexts.filter(c=>c.sourceType===type);
      if(contexts.length!==1)throw Error('Mehrere Bankkennungen. Bitte die Belege für das neue Konto einzeln auswählen.');
      const [{sourceId,index}]=contexts;
      const draft=structuredClone(reviewModel),providerId=form.querySelector('select')?.value||providers[0]?.id;
      if(providers.length>1&&!form.querySelector('select').value)throw Error('Bitte den zugehörigen Flatex-Anbieter auswählen.');
      const provider=providers.length?providers.find(p=>p.id===providerId):createProvider({name:'Flatex',type:'broker'});
      if(!provider)throw Error('Flatex-Anbieter nicht eindeutig.');
      if(!providers.length)draft.providers.push(provider);
      const account=createAccount({providerId:provider.id,name:form.querySelector('input').value,type:type==='depot'?'securities':'checking',currency:'EUR'},draft);
      draft.accounts.push(account);
      // Reuse the standard CSV identity planner for empty positions only.
      // No journal, bindings or source history are taken from that plan.
      const files=flatexNativeDocuments.filter(f=>f.document.type===type).map(f=>({...f,kind:'flatex'}));
      const identity=draftSharedImportIdentity(draft,files);
      const positions=identity.proposed.positions;
      if(identity.decisions.length||!positions.length||positions.some(p=>p.accountId!==account.id||p.quantityExact!=='0'||p.currency!=='EUR')||
         identity.rows.some(row=>row.accountId!==account.id||row.status!=='new'))
       throw Error('Keine eindeutige neue EUR-Zuordnung. Vorhandene Konten und Quellbelege prüfen.');
      draft.positions.push(...positions);
      const bindings={...flatexBindings,[sourceId]:{accountId:account.id}};
      const context=reviewNativeFlatexBindings(draft,flatexSourceIdentities,bindings).contexts[index];
      if(!context?.accountSnapshot)throw Error('Kontozuordnung nicht eindeutig.');
      flatexProposal={draft,baseline:JSON.stringify(model),revision:portfolioStore.revision};
      flatexBindings={...bindings,[sourceId]:{accountId:account.id,confirmed:true,accountSnapshot:context.accountSnapshot}};
      flatexBindingAction++;flatexSimulation=null;flatexSimulationStatus='';clearNativeApproval();
      flatexNetOpeningConfirmed=false;flatexNetClosingConfirmed=false;
      renderFlatexNative();$('flatexNativeBindings').open=true;
      ($('flatexBindingAccount-'+index)||$('flatexNativeBindings').querySelector('summary'))?.focus({preventScroll:true});
     }catch(error){
      $('dialogError').textContent=error.message;$('dialogError').classList.remove('hidden');
      $('dialogError').tabIndex=-1;$('dialogError').focus({preventScroll:true});
     }
    });
   }
  }
  $('csvReview').querySelectorAll('[data-flatex-scope]').forEach(button=>button.addEventListener('click',()=>{
   const i=Number(button.dataset.flatexScope);
   try{
    if(staging.stale||saving||busy||otherTabChangedPortfolio||loadFailure)throw Error('Datenstand geändert – neu laden.');
    const f=flatexNativeDocuments[i],document=bindNativeFlatexSourceContext(f.document,{scope:$('flatexScope-'+i).value.trim(),confirmed:$('flatexScopeConfirm-'+i).checked});
    const documents=flatexNativeDocuments.map((v,j)=>j===i?{...v,document}:v),docs=documents.map(f=>f.document);
    const identities=inspectNativeFlatexSourceIdentities(docs),links=inspectNativeFlatexOrderLinks(docs),amounts=auditNativeFlatexSettlementAmounts(docs);
    flatexNativeDocuments=documents;flatexSourceIdentities=identities;flatexNativeLinks=links;flatexNativeAmounts=amounts;
    flatexProposal=null;flatexBindings={};flatexBindingAction++;flatexNetSelected=[];flatexNetOpeningQuantities={};flatexNetExpectedClosing={};flatexNetClosingConfirmed=false;flatexNetOpeningConfirmed=false;flatexSimulation=null;clearNativeApproval();
    renderFlatexNative();$('csvReview').querySelector('[data-flatex-scope-edit="'+i+'"]').focus();
   }catch(error){$('flatexScopeStatus-'+i).textContent=error.message;}
  }));
  $('csvReview').querySelectorAll('[data-flatex-scope-edit]').forEach(button=>button.addEventListener('click',()=>{
   if(staging.stale||saving||busy||otherTabChangedPortfolio||loadFailure)return;
   const i=Number(button.dataset.flatexScopeEdit),{sourceContext,...raw}=flatexNativeDocuments[i].document;
   flatexNativeDocuments=flatexNativeDocuments.map((f,j)=>j===i?{...f,document:Object.freeze(raw)}:f);
   const docs=flatexNativeDocuments.map(f=>f.document);
   flatexSourceIdentities=inspectNativeFlatexSourceIdentities(docs);flatexNativeLinks=inspectNativeFlatexOrderLinks(docs);flatexNativeAmounts=auditNativeFlatexSettlementAmounts(docs);
   flatexProposal=null;flatexBindings={};flatexBindingAction++;flatexNetSelected=[];flatexNetOpeningQuantities={};flatexNetExpectedClosing={};flatexNetClosingConfirmed=false;flatexNetOpeningConfirmed=false;flatexSimulation=null;clearNativeApproval();renderFlatexNative();$('flatexScope-'+i).focus();
  }));
  $('flatexNativeBindings').insertAdjacentHTML('afterend',flatexNativeSimulationMarkup(flatexSimulation,{mode:flatexSimulationMode,disabled:staging.stale,model:reviewModel}));
  if(['net','net-remove','net-augment','net-backfill'].includes(flatexSimulationMode)){
   const pairs=inspectFlatexNetPairs(flatexNativeDocuments.map(f=>f.document));
   const available=flatexSimulationMode==='net-remove'?pairs.pairs.filter(p=>model.bookings.some(b=>b.netSettlement?.id===p.id)):pairs.pairs;
   $('flatexSimulationMode').closest('label').insertAdjacentHTML('afterend','<div id="flatexNetSelection"><p class="small-help">'+available.length+' eindeutige EUR-Paare · '+pairs.reviewCount+' weitere Prüfgruppen bleiben offen. Nur angekreuzte Gruppen werden übernommen. Bestehende reine Stückhistorien lassen sich ausschließlich als vollständig geprüfter Stapel im Ergänzungsmodus ergänzen.</p><p id="flatexNetSelectionStatus" class="small-help" role="status">'+flatexNetSelected.filter(id=>available.some(p=>p.id===id)).length+' von '+available.length+' Paaren ausgewählt · '+Math.min(available.length,flatexNetLimit)+' angezeigt.</p><div class="flatex-net-actions"><button type="button" id="flatexNetSelectAll" class="btn outline" '+(staging.stale||flatexSimulationBusy||available.length===0||available.length>2500?'disabled':'')+'>Alle '+available.length+' EUR-Paare auswählen</button><button type="button" id="flatexNetSelectNone" class="btn outline" '+(staging.stale||flatexSimulationBusy?'disabled':'')+'>Auswahl leeren</button></div>'+(available.length>2500?'<p class="small-help">Höchstens 2500 Paare je geprüfter Auswahl. Wähle einen kleineren Umfang.</p>':'')+available.slice(0,flatexNetLimit).map(p=>'<label class="flatex-binding-confirm"><input type="checkbox" data-flatex-net="'+esc(p.id)+'" '+(flatexNetSelected.includes(p.id)?'checked ':'')+(staging.stale?'disabled':'')+'>Order '+esc(p.orderReference)+' · '+esc(p.date)+' · '+esc(p.isin)+' · Brutto '+esc(p.grossExact)+' EUR · Nettocash '+esc(p.cashExact)+' EUR · ungeklärt '+esc(p.differenceExact)+' EUR</label>').join('')+(available.length>flatexNetLimit?'<button type="button" id="flatexNetMore" class="btn outline">Weitere Paare anzeigen</button>':'')+(['net','net-augment','net-backfill'].includes(flatexSimulationMode)?'<p class="small-help">'+(flatexSimulationMode==='net-backfill'?'Datum der unabhängig belegten Anfangsmengen wählen. Die gespeicherten Mengen sind Endbestände.':'Beim ersten Import belegte Anfangsbestände bestätigen. Beim Ergänzen späterer EUR-Paare bleiben die vorhandenen Anfangsbestände erhalten; diese Bestätigung ist dann nicht erneut erforderlich.')+'</p><label class="field"><span>Erstimport: Belegdatum der Anfangsbestände</span><input type="date" id="flatexNetOpeningDate" value="'+esc(flatexNetOpeningDate)+'"></label><label class="flatex-binding-confirm"><input type="checkbox" id="flatexNetOpeningConfirmed" '+(flatexNetOpeningConfirmed?'checked':'')+'>Im Ergänzungsmodus bestätige ich nur den aktuellen Geldkontobestand als belegten Cashanfang. Beim Erstimport bestätige ich die Mengen aller betroffenen Positionen als Anfangsbestände an diesem Tag. Ich verwende keine heutigen Endsalden für historische Käufe.</label>':'')+'</div>');
   if(flatexSimulationMode==='net-backfill'){
    const ids=new Set();
    for(const proof of pairs.pairs.filter(p=>flatexNetSelected.includes(p.id))){
     const dc=staging.contexts.find(c=>c.sourceId===proof.depot.sourceId),cc=staging.contexts.find(c=>c.sourceId===proof.account.sourceId);
     for(const p of model.positions)if(dc?.confirmed&&p.accountId===dc.accountId&&p.isin===proof.isin||cc?.confirmed&&p.accountId===cc.accountId&&p.kind==='cash'&&p.currency==='EUR')ids.add(p.id);
    }
    $('flatexNetOpeningConfirmed').parentElement.lastChild.textContent=' Ich bestätige das Datum der separat belegten Anfangsmengen. Die gespeicherten Positionen bleiben die Endbestände.';
    $('flatexNetSelection').insertAdjacentHTML('beforeend','<div id="flatexNetClosingControls"><p class="small-help">Die gespeicherten Mengen sind beobachtete Endbestände. Gib Anfangsmengen und Endbestände aus unabhängigen Belegen ein. Der gesamte ausgewählte Verlauf muss exakt zum Endbestand führen; Stücke, Cash und spätere Referenzwerte bleiben unverändert. Datierte Eröffnungen und bestehende Buchungen werden geschützt.</p>'+model.positions.filter(p=>ids.has(p.id)).map((p,i)=>'<div class="dialog-group"><strong>'+esc(p.name)+'</strong><label class="field"><span>Belegte Anfangsmenge</span><input id="flatexNetStart-'+i+'" data-flatex-start="'+esc(p.id)+'" inputmode="decimal" value="'+esc(flatexNetOpeningQuantities[p.id]??'')+'"></label><label class="field"><span>Unabhängig belegter Endbestand</span><input id="flatexNetEnd-'+i+'" data-flatex-end="'+esc(p.id)+'" inputmode="decimal" value="'+esc(flatexNetExpectedClosing[p.id]??'')+'"></label></div>').join('')+'<label class="flatex-binding-confirm"><input type="checkbox" id="flatexNetClosingConfirmed" '+(flatexNetClosingConfirmed?'checked':'')+'>Anfangsmengen und Endbestände stammen aus unabhängigen Belegen. Die ausgewählte Historie liegt vollständig vor den erhaltenen Referenzständen.</label></div>');
   }
   const resetNet=()=>{flatexBindingAction++;flatexSimulation=null;clearNativeApproval();renderFlatexNative();};
   const setNetSelection=(ids,focus)=>{
    if(staging.stale||flatexSimulationBusy||saving||busy||otherTabChangedPortfolio||loadFailure)return;
    if(ids.length>2500||new Set(ids).size!==ids.length||ids.some(id=>!available.some(p=>p.id===id)))return;
    flatexNetSelected=ids;flatexNetOpeningQuantities={};flatexNetExpectedClosing={};flatexNetClosingConfirmed=false;
    resetNet();$('flatexNetSelection').querySelector(focus)?.focus();
   };
   $('flatexNetSelectAll').addEventListener('click',()=>setNetSelection(available.map(p=>p.id),'#flatexNetSelectAll'));
   $('flatexNetSelectNone').addEventListener('click',()=>setNetSelection([],'#flatexNetSelectNone'));
   $('flatexNetSelection').querySelectorAll('[data-flatex-net]').forEach(el=>el.addEventListener('change',e=>{const id=e.target.dataset.flatexNet;setNetSelection(e.target.checked?[...new Set([...flatexNetSelected,id])]:flatexNetSelected.filter(x=>x!==id),'[data-flatex-net="'+id+'"]');}));
   $('flatexNetOpeningDate')?.addEventListener('change',e=>{flatexNetOpeningDate=e.target.value;flatexNetOpeningConfirmed=false;resetNet();$('flatexNetOpeningDate').focus();});
   $('flatexNetOpeningConfirmed')?.addEventListener('change',e=>{flatexNetOpeningConfirmed=e.target.checked;resetNet();$('flatexNetOpeningConfirmed').focus();});
   for(const [attribute,values] of [['start',flatexNetOpeningQuantities],['end',flatexNetExpectedClosing]])$('flatexNetSelection').querySelectorAll('[data-flatex-'+attribute+']').forEach(el=>el.addEventListener('input',e=>{const key=e.target.dataset[attribute==='start'?'flatexStart':'flatexEnd'];values[key]=e.target.value.trim().replace(',','.');flatexBindingAction++;flatexNetClosingConfirmed=false;flatexSimulation=null;clearNativeApproval();$('flatexNetClosingConfirmed').checked=false;$('flatexSimulationResult')?.remove();importEditor.submitBlocked=true;$('saveDialog').disabled=true;$('saveDialog').textContent='Nur Vorschau';}));
   $('flatexNetClosingConfirmed')?.addEventListener('change',e=>{flatexNetClosingConfirmed=e.target.checked;resetNet();$('flatexNetClosingConfirmed').focus();});
   $('flatexNetMore')?.addEventListener('click',()=>{flatexNetLimit+=20;renderFlatexNative();});
  }
  $('flatexSimulationRun').disabled=staging.stale||flatexSimulationBusy||!flatexSimulationMode||staging.contexts.some(c=>!c.confirmed);
  if(flatexSimulation?.eligible&&(flatexSimulation.preview.ready>0||flatexSimulation.preview.evidenceUpdates>0)){
   $('flatexSimulationResult').insertAdjacentHTML('beforeend','<div class="dialog-group"><button type="button" id="flatexNativeBackup" class="btn outline">Backup herunterladen</button><p id="flatexNativeBackupStatus" class="small-help">'+(flatexNativeBackupBaseline?'Backup-Download gestartet. Prüfe, ob du die Datei sicher abgelegt hast.':'Vor der Übernahme ist eine lokale Sicherung erforderlich.')+'</p><label class="flatex-binding-confirm"><input type="checkbox" id="flatexNativeAccept" '+(flatexNativeAccepted?'checked ':'')+(!flatexNativeBackupBaseline?'disabled':'')+'>Ich habe das Backup sicher abgelegt und den gesamten Stapel geprüft. '+(flatexSimulationMode==='net-remove'?'Ausgewählte Wirtschaftsgruppen vollständig zurücknehmen; Quellenbelege und Wiederimportsperre erhalten.':flatexSimulationMode==='net-augment'?'Nur Nettocash zur ausgewählten Stückhistorie ergänzen; Stückzahlen und ursprüngliche Kauf-/Verkaufsbelege bleiben erhalten. Kosten bleiben unbekannt.':flatexSimulationMode==='net-backfill'?'Historische EUR-Paare anhand der belegten Anfangsmengen journalisieren. Beobachtete Endbestände bleiben unverändert; Kosten bleiben unbekannt.':flatexSimulationMode==='net'?'Ausgewählte EUR-Paare mit Stück- und Nettocashwirkung übernehmen. Ungeklärte Differenzen sind keine bestätigten Gebühren oder Steuern; Kosten bleiben unbekannt.':'Nur Stückhistorie übernehmen; Gebühren, Steuern und Kosten bleiben unbekannt.')+'</label></div>');
   $('flatexNativeAccept').addEventListener('change',event=>{flatexNativeAccepted=event.target.checked;renderFlatexNative();$('flatexNativeAccept').focus();});
   $('flatexNativeBackup').addEventListener('click',async()=>{
    const generation=selectionGeneration,action=++flatexBindingAction,result=flatexSimulation;
    const current=()=>generation===selectionGeneration&&action===flatexBindingAction&&editor===importEditor&&$('editDialog').open&&result===flatexSimulation;
    clearNativeApproval();flatexSimulationBusy=true;renderFlatexNative();$('flatexNativeBackup').disabled=true;
    let failure;
    try{
     if(saving||busy||loadFailure||otherTabChangedPortfolio||flatexBindingStale)throw Error('Datenstand nicht aktuell.');
     await portfolioStore.assertCurrent();if(!current())return;
     if(saving||busy||loadFailure||otherTabChangedPortfolio||!simulationCurrent(result))throw Error('Datenstand geändert.');
     await downloadBeforeImport(flatexBackupName(),true,()=>current()&&simulationCurrent(result));
     flatexNativeBackupBaseline=result.preview.baseline;
    }catch(error){
     if(!current())return;
     clearNativeApproval();flatexSimulation=null;flatexBindings={};flatexBindingStale=true;
     failure=String(error.message||error);
    }
    if(generation!==selectionGeneration||action!==flatexBindingAction||editor!==importEditor||!$('editDialog').open)return;
    flatexSimulationBusy=false;renderFlatexNative();$('flatexNativeSimulation').open=true;($('flatexNativeAccept')||$('flatexNativeSimulation')).focus();
    if(failure){$('dialogError').textContent=failure;$('dialogError').classList.remove('hidden');}
   });
  }
  for(const id of opened){const e=$(id);if(e)e.open=true;}
  $('csvReviewStatus').textContent='Flatex Originalformat: '+count+' Zeilen, nur lokale Vorschau. '+flatexSimulationStatus;
  importEditor.submitBlocked=!nativeCommitReady();$('saveDialog').disabled=importEditor.submitBlocked;$('saveDialog').textContent=importEditor.submitBlocked?'Nur Vorschau':'Übernehmen';
  $('flatexSimulationMode').addEventListener('change',event=>{
   flatexBindingAction++;flatexSimulation=null;flatexSimulationBusy=false;flatexSimulationStatus='';
   clearNativeApproval();
   flatexSimulationMode=['append','backfill','net','net-remove','net-augment','net-backfill'].includes(event.target.value)?event.target.value:'';
   renderFlatexNative();$('flatexSimulationMode').focus();
  });
  $('flatexSimulationRun').addEventListener('click',async()=>{
   const generation=selectionGeneration,action=++flatexBindingAction,mode=flatexSimulationMode,baseline=JSON.stringify(model),revision=portfolioStore.revision;
   const current=()=>generation===selectionGeneration&&action===flatexBindingAction&&editor===importEditor&&$('editDialog').open;
   flatexSimulation=null;flatexSimulationBusy=true;flatexSimulationStatus='Stückhistorie wird geprüft.';renderFlatexNative();
   clearNativeApproval();
   try{
    if(!mode||saving||busy||loadFailure||otherTabChangedPortfolio||flatexBindingStale)throw Error('Datenstand oder Modus nicht prüfbar.');
    await portfolioStore.assertCurrent();if(!current())return;
    if(!proposalCurrent()||revision!==portfolioStore.revision||baseline!==JSON.stringify(model)||saving||busy||loadFailure||otherTabChangedPortfolio)throw Error('Datenstand geändert.');
    const result=simulateNative(mode);
    await portfolioStore.assertCurrent();if(!current())return;
    if(!proposalCurrent()||revision!==portfolioStore.revision||baseline!==JSON.stringify(model)||saving||busy||loadFailure||otherTabChangedPortfolio)throw Error('Datenstand geändert.');
    flatexSimulationRevision=revision;flatexSimulation=result;flatexSimulationStatus=result.eligible?'Stückhistorie simuliert. Keine Übernahme.':'Simulation gesperrt: '+result.reason;
   }catch{
    if(!current())return;
    flatexSimulation=null;flatexBindings={};flatexBindingStale=true;flatexSimulationStatus='Datenstand nicht aktuell prüfbar – neu laden.';
   }
   if(!current())return;
   flatexSimulationBusy=false;renderFlatexNative();$('flatexNativeSimulation').open=true;
   ($('flatexSimulationResult')||$('flatexNativeSimulation')).setAttribute('tabindex','-1');
   ($('flatexSimulationResult')||$('flatexNativeSimulation')).focus();
  });
  $('flatexNativeShowMore')?.addEventListener('click',()=>{const previous=flatexNativeLimit;flatexNativeLimit+=50;renderFlatexNative();$('csvReview').querySelectorAll('.performance-details')[previous]?.querySelector('summary')?.focus();});
  $('flatexOrdersShowMore')?.addEventListener('click',()=>{const previous=flatexOrderLimit;flatexOrderLimit+=20;renderFlatexNative();$('flatexOrderGroup-'+previous)?.querySelector('summary')?.focus();});
  for(const button of $('csvReview').querySelectorAll('[data-flatex-order-legs]'))button.addEventListener('click',()=>{const i=Number(button.dataset.flatexOrderLegs),previous=flatexLegLimits[i]??20;flatexLegLimits[i]=previous+20;renderFlatexNative();$('flatexOrderLeg-'+i+'-'+previous)?.focus();});
  $('flatexBindingsShowMore')?.addEventListener('click',()=>{const previous=flatexBindingLimit;flatexBindingLimit+=20;renderFlatexNative();$('flatexBinding-'+previous)?.focus();});
  const updateBinding=async(control,confirm)=>{
   const i=Number(confirm?control.dataset.flatexBindingConfirm:control.dataset.flatexBindingAccount),context=staging.contexts[i],generation=selectionGeneration,action=++flatexBindingAction;
   if(!context?.sourceId)return;
   const desired=confirm&&control.checked,accountId=confirm?(flatexBindings[context.sourceId]?.accountId||''):control.value;
   flatexBindings[context.sourceId]={accountId,confirmed:false,accountSnapshot:''};
   flatexNetOpeningQuantities={};flatexNetExpectedClosing={};flatexNetClosingConfirmed=false;flatexNetOpeningConfirmed=false;
   flatexSimulation=null;flatexSimulationBusy=false;flatexSimulationStatus='';
   clearNativeApproval();
   $('flatexSimulationResult')?.remove();$('flatexSimulationRun').disabled=true;
   importEditor.submitBlocked=true;$('saveDialog').disabled=true;$('saveDialog').textContent='Nur Vorschau';
   for(const value of $('csvReview').querySelectorAll('.flatex-amount-review'))value.remove();
   if(!confirm&&$('flatexBindingConfirm-'+i))$('flatexBindingConfirm-'+i).checked=false;
   for(const c of $('csvReview').querySelectorAll('[data-flatex-binding-account],[data-flatex-binding-confirm]'))c.disabled=true;
   try{
    if(loadFailure||otherTabChangedPortfolio||flatexBindingStale)throw Error('Datenstand geändert.');
    await portfolioStore.assertCurrent();
    if(generation!==selectionGeneration||action!==flatexBindingAction||editor!==importEditor||!$('editDialog').open)return;
    const current=reviewNativeFlatexBindings(nativeModel(),flatexSourceIdentities,flatexBindings).contexts[i];
    if(desired&&current?.sourceId===context.sourceId&&current.accountId===accountId&&!current.disabled)flatexBindings[context.sourceId]={accountId,confirmed:true,accountSnapshot:current.accountSnapshot};
    renderFlatexNative();$(control.id)?.focus();
   }catch{
    if(generation!==selectionGeneration||action!==flatexBindingAction||editor!==importEditor||!$('editDialog').open)return;
    flatexBindings={};flatexBindingStale=true;renderFlatexNative();$('flatexNativeBindings').open=true;
   }
  };
  for(const control of $('csvReview').querySelectorAll('[data-flatex-binding-account]'))control.addEventListener('change',()=>updateBinding(control,false));
  for(const control of $('csvReview').querySelectorAll('[data-flatex-binding-confirm]'))control.addEventListener('change',()=>updateBinding(control,true));
 };
 importEditor.invalidateNativeSimulation=()=>{
  if(editor!==importEditor||!$('editDialog').open)return;
  if(shared.active){shared.invalidate();return;}
  if(!flatexNativeDocuments)return;
  flatexBindingAction++;flatexSimulation=null;flatexSimulationBusy=false;clearNativeApproval();flatexBindings={};flatexBindingStale=true;renderFlatexNative();
 };
 const analysis=createCSVAnalysis((done,total)=>{
  $('csvCancelAnalysis').hidden=false;
  $('csvAnalysisStatus').textContent='Dateien werden lokal geprüft · '+done+' von '+total;
 });
 function cancelAnalysis(){
  selectionGeneration++;analysis.cancel();detailDocuments=[];shared.reset();bitcoinReview=sharedEdited=false;
  $('csvCancelAnalysis')?.setAttribute('hidden','');
 }
 importEditor.cancelCSVAnalysis=cancelAnalysis;
 function discardSelection(){
  cancelAnalysis();
  for(const id of ['csvFile','csvFlatexDepot','csvFlatexAccount','krakenApiTradesFile'])$(id).value='';
  droppedKrakenFiles=[];
  $(nativeFileMode?'csvFlatexDepot':'csvFile').focus();
  $('csvAnalysisStatus').textContent='CSV-Analyse abgebrochen.';
  $('csvReview').textContent='';
  $('csvReviewStatus').textContent='';
 }
 $('csvCancelAnalysis').onclick=discardSelection;
 async function chooseCSV(dropped,retained=[],reconcile=false){
  if(editor!==importEditor||!$('editDialog').open)return;
  const changingBitcoin=sharedEdited&&detailDocuments.some(d=>d.kind==='bittr')&&
   detailDocuments.every(d=>d.kind==='bittr'||d.kind==='ledger');
  if((bitcoinReview||changingBitcoin)&&!editorDiscardGuard.mayClose()){
   // Only a replacement file selection has already changed the FileList.
   if(dropped?.target===$('csvFile'))$('csvFile').value='';
   $('csvSource').value=bitcoinReview?'ledger':'preview';
   return;
  }
  cancelAnalysis();
  flatexNetSelected=[];flatexNetOpeningDate='';flatexNetOpeningConfirmed=false;flatexNetOpeningQuantities={};flatexNetExpectedClosing={};flatexNetClosingConfirmed=false;
  const generation=selectionGeneration;
  syncFileInputs();$('saveDialog').hidden=false;
  const format=$('csvSource').value,source=format==='preview'?'auto':format,api=source==='kraken-api';
  const select=(files,category=null)=>[...files].map(file=>({file,category}));
  if(api&&Array.isArray(dropped))droppedKrakenFiles=dropped;
  const selected=api&&droppedKrakenFiles.length?select(droppedKrakenFiles):Array.isArray(dropped)?select(dropped):
   source==='flatex-native'?[...select($('csvFlatexDepot').files,'depot'),...select($('csvFlatexAccount').files,'account')]:select($('csvFile').files);
  $('csvAnalysisStatus').textContent='';$('csvAnalysisResults').innerHTML='';$('csvReviewStatus').textContent='';
  ledgerDocument=null;ledgerAssignments={};ledgerLimit=50;ledgerMode=false;importEditor.submitBlocked=api;
  krakenDocument=null;krakenLimit=50;krakenMode=false;krakenInputs=[];krakenEconomics=null;
  krakenComparison=null;krakenTradesLimit=50;
  bitpandaDocument=null;bitpandaLimit=50;bitpandaMode=false;bitpandaInputs=[];bitpandaEconomics=null;
  flatexNativeDocuments=null;flatexNativeLimit=50;flatexNativeMode=source==='flatex-native';if(flatexNativeMode)importEditor.submitBlocked=true;
  flatexNativeLinks=null;flatexNativeAmounts=null;flatexOrderLimit=20;flatexLegLimits={};
  flatexProposal=null;flatexSourceIdentities=null;flatexBindings={};flatexBindingLimit=20;flatexBindingStale=false;flatexBindingAction++;
  flatexSimulationMode='';flatexSimulation=null;flatexSimulationBusy=false;flatexSimulationStatus='';
  clearNativeApproval();
  parsed=null;brokerImport=null;brokerAccepted=false;brokerBackupDownloaded=false;backfillRequested=false;bankEURConfirmed=false;positionOverrides={};fxRateOverrides={};skippedLines=[];
  $('csvDownloadAudit').classList.add('hidden');
  $('saveDialog').disabled=true;$('saveDialog').textContent=api?'Nur Vorschau':'Buchungen importieren';$('csvBrokerStatus').innerHTML='';
  if(!selected.length&&!retained.length){
   const prompt=api?'Bitte ein Kraken-Hauptbuch als CSV oder eine Ledgers-Antwort als JSON auswählen.':'Bitte CSV-Datei auswählen.';
   $('csvMapping').innerHTML='';$('csvReview').textContent=prompt;$('csvReviewStatus').textContent=prompt;return;
  }
  try{
   $('csvMapping').innerHTML='';$('csvReview').textContent='';
   if(api){
    const ledgerFile=selected[0].file,tradesFile=$('krakenApiTradesFile').files[0];
    if(selected.length!==1||[ledgerFile,tradesFile].some(file=>file?.size>KRAKEN_LEDGER_API_MAX_BYTES))
     throw Error('Eine Hauptbuch-Datei und optional eine Trades-Datei mit jeweils höchstens 2 MB auswählen.');
    const [ledgerBytes,tradesBytes]=await Promise.all([ledgerFile.arrayBuffer(),tradesFile?.arrayBuffer()]);
    if(generation!==selectionGeneration||editor!==importEditor||!$('editDialog').open)return;
    const decoder=new TextDecoder('utf-8',{fatal:true});
    const ledgerCSV=/\.csv$/i.test(ledgerFile.name);
    if(ledgerCSV&&tradesFile&&!/\.csv$/i.test(tradesFile.name))throw Error('Für den Vergleich mit einem Hauptbuch-CSV bitte Trades-CSV auswählen.');
    krakenDocument=ledgerCSV?parseKrakenLedgerCSV(readCSVText(ledgerBytes)):parseKrakenLedgerResponse(decoder.decode(ledgerBytes));
    if(tradesBytes)krakenComparison=/\.csv$/i.test(tradesFile.name)
     ?reconcileKrakenTradesCSV(krakenDocument,readCSVText(tradesBytes))
     :reconcileKrakenTradesResponse(krakenDocument,decoder.decode(tradesBytes));
    renderKraken();return;
   }
   if(retained.length+selected.length>CSV_MAX_FILES)throw Error('Bitte 1 bis 20 CSV-Dateien auswählen.');
   const added=selected.length?await analysis.read(selected):[];
   if(!added||generation!==selectionGeneration||editor!==importEditor||!$('editDialog').open)return;
   const inputs=retained.concat(added);
   if(source!=='flatex-native')detailDocuments=inputs;
   const total=inputs.reduce((n,file)=>n+(file.rows??0),0),kinds=new Set(inputs.map(file=>file.kind));
   showCSVAnalysis(inputs,total);
   const group=k=>k==='unknown'?'generic':k==='ledger'&&kinds.has('bittr')?'bittr':k;
   const mixed=new Set(inputs.map(file=>group(file.kind))).size>1;
   const failed=inputs.find(file=>file.failed);
   if(failed)throw Error(failed.name+': '+failed.findings[0].message);
   const supported=canReviewSharedImport(inputs);
   if(source==='auto'&&supported){
    // A single broker still has its own detailed operations (e.g. withdrawals).
    // Multiple original profiles and order evidence need the joint validator.
    const bundle=kinds.size>1||(inputs.length>1&&!kinds.has('flatex'));
    if(bundle||inputs.some(krakenOrderDocument)||kinds.has('bittr')||reconcile){
     shared.review(inputs,mixedReviewTargets(model,inputs));return;
    }
    const task={flatex:'Flatex – Nettoabrechnungen, Geldbewegungen und Kapitalmaßnahmen prüfen',
     kraken:'Kraken – Anfangsbestand und Buchungen abgleichen',bitpanda:'Bitpanda – Anfangs- und Endbestände abgleichen',
     ledger:'Ledger Live – BTC-Belege mit verifizierter Wallet verknüpfen'}[inputs[0].kind];
    if(task){
     const action=document.createElement('button');
     action.type='button';action.className='btn outline';action.id='csvReconcile';action.textContent=task;
     action.onclick=()=>{if(generation===selectionGeneration)void chooseCSV([],inputs,true);};
     $('csvAnalysisResults').append(action);
    }
   }
   if(mixed||total>CSV_MAX_ROWS||inputs.some(file=>file.kind==='generic'&&file.findings.length)||kinds.has('foliolab')||kinds.has('flatex-report')||
    (inputs.length>1&&['ledger','kraken','bitpanda'].some(kind=>kinds.has(kind))&&!kinds.has('bittr'))){
    importEditor.submitBlocked=true;
    const unsupported=inputs.find(file=>!canReviewSharedImport([file]));
    const reason=total>CSV_MAX_ROWS?'Insgesamt höchstens 5.000 Quellzeilen auswählen.':
     unsupported?unsupported.name+' getrennt prüfen. Nur Originalexporte von Flatex AT, Bittr, Ledger Live, Kraken oder Bitpanda gemeinsam auswählen.':
     'Für mehrere Originalexporte die automatische Erkennung verwenden.';
    $('csvReview').textContent='Formatanalyse abgeschlossen. Keine Übernahme. '+reason;
    return;
   }
   if(kinds.has('bittr')){
    if(source!=='ledger')throw Error('Bittr-/Ledger-Dateien über die automatische Erkennung gemeinsam prüfen.');
    const wallets=model.positions.filter(p=>p.wallet?.enabled&&p.wallet.chain.startsWith('btc'));
    if(wallets.length!==1)throw Error('Genau eine Bitcoin-Wallet erforderlich. Wallet-Zuordnung zuerst klären.');
    const bitcoin=combineUnifiedBitcoinDocuments(inputs.map(file=>file.document));
    if(bitcoin.receipts.length>1000){$('csvReview').textContent='Formatanalyse abgeschlossen. Noch nichts gespeichert.';return;}
    // One intake and one guarded editor. The wallet controller owns only
    // the selected purchase groups, including their individual reversal.
    const slot=document.createElement('section'),positionId=wallets[0].id;
    $('csvReview').replaceChildren(slot);
    bitcoinReview=true;importEditor.submitBlocked=true;importEditor.dirty=true;
    $('saveDialog').hidden=true;
    let revision=portfolioStore.revision;
    const live=()=>generation===selectionGeneration&&editor===importEditor&&$('editDialog').open&&
     slot.isConnected&&slot.parentNode===$('csvReview');
    const wallet=createUnifiedBitcoinUI({host:slot,embedded:true,getModel:()=>model,
     getContext:()=>({positionId,bitcoin:true}),isBusy:()=>!live()||saving||editorSubmitting,
     onBusy:busy=>{editorSubmitting=busy;$('dialogFields').inert=busy;},
     onDiscard(){
      discardSelection();importEditor.dirty=false;
      $('csvAnalysisResults').replaceChildren();$('csvAnalysisStatus').textContent='Vorschau verworfen.';
     },
     async commit(draft){
      await portfolioStore.assertCurrent();
      if(!live()||revision!==portfolioStore.revision)throw Error('Auswahl oder Datenstand geändert.');
      assertBookingWritable();
      const written=await commitWalletBookings(draft);
      revision=portfolioStore.revision;importEditor.dirty=false;
      return written;
     }});
    wallet.loadDocuments(bitcoin);return;
   }
   if(source==='flatex-native'||kinds.has('flatex')){
    flatexNativeMode=true;importEditor.submitBlocked=true;
    if(!['auto','flatex-native'].includes(source)||!kinds.has('flatex'))throw Error('Flatex-Originale bitte über die native Flatex-Vorschau prüfen.');
    const documents=inputs.map(({name,document,category})=>{
     if(category&&document.type!==category)throw Error((category==='depot'?'Depotumsätze':'Kontoumsätze')+': falsche Dateikategorie.');
     return {name,document};
    });
    const nativeDocuments=withRetainedFlatexDepot(model,documents.map(f=>f.document));
    if(nativeDocuments.length>documents.length)documents.push({name:'Gespeicherte Depotbelege',document:nativeDocuments.at(-1)});
    const links=inspectNativeFlatexOrderLinks(nativeDocuments),identities=inspectNativeFlatexSourceIdentities(nativeDocuments),amounts=auditNativeFlatexSettlementAmounts(nativeDocuments);
    let stale=Boolean(loadFailure)||otherTabChangedPortfolio;try{await portfolioStore.assertCurrent();}catch{stale=true;}
    if(generation!==selectionGeneration||editor!==importEditor||!$('editDialog').open)return;
    if(!stale)flatexBindings=priorFlatexBindings(model,identities);
    flatexNativeLinks=links;flatexNativeAmounts=amounts;flatexSourceIdentities=identities;flatexBindingStale=stale;flatexNativeDocuments=documents;
    renderFlatexNative();return;
   }
   if(source==='bitpanda'||kinds.has('bitpanda')){
    bitpandaMode=true;importEditor.submitBlocked=true;
    if(!['auto','bitpanda'].includes(source)||!kinds.has('bitpanda'))throw Error('Bitpanda-Exporte bitte über die native Bitpanda-Vorschau prüfen.');
    bitpandaInputs=inputs.map(f=>f.document);bitpandaDocument=bitpandaInputs[0];renderBitpanda();return;
   }
   if(source==='kraken'||kinds.has('kraken')){
    krakenMode=true;importEditor.submitBlocked=true;
    if(!['auto','kraken'].includes(source)||!kinds.has('kraken'))throw Error('Kraken-Ledgers bitte über die native Kraken-Vorschau prüfen.');
    krakenInputs=inputs.map(f=>f.document);krakenDocument=krakenInputs[0];renderKraken();return;
   }
   if(source==='ledger'||kinds.has('ledger')){
    if(!['auto','ledger'].includes(source)||!kinds.has('ledger'))throw Error('Ledger-Live-Exporte bitte über die native Ledger-Vorschau prüfen.');
    ledgerMode=true;ledgerDocument=inputs[0].document;renderLedger();return;
   }
   if(source==='flatex'||(source==='auto'&&kinds.has('flatex-beta'))){
    if(!kinds.has('flatex-beta'))throw Error('Kein unterstützter Flatex-Depot- oder Kontoumsatzexport.');
    brokerImport=prepareFlatexImport(inputs,{analyzed:true});parsed=brokerImport.parsed;
    $('csvDownloadAudit').classList.remove('hidden');
    const other=brokerImport.issues.filter(x=>x.code==='unsupported');
    const critical=brokerImport.issues.filter(x=>x.code!=='unsupported');
    const report=brokerImport.reports.map(x=>esc(x.name)+' · '+(x.type==='depot'?'Depot':'Konto')+' ('+esc(x.variant)+')').join('<br>');
    const settlementPairs=pairFlatexSettlements(brokerImport);
    $('csvBrokerStatus').innerHTML='<div class="csv-import-review"><h3>Flatex-Export erkannt</h3><p class="small-help">'+report+'</p>'+
     '<p>'+parsed.rows.length+' Käufe/Verkäufe · '+brokerImport.duplicates+' doppelte Referenzen · '+brokerImport.cashItems.length+' Kontoumsätze nur zur Prüfung · '+other.length+' weitere Depotvorgänge · '+critical.length+' problematische Zeilen</p>'+
     (brokerImport.cashItems.length?'<p class="small-help">Mögliche Depot-/Kontoumsatz-Paare: '+settlementPairs.paired.length+' · '+settlementPairs.uncertain.length+' mehrdeutig · '+settlementPairs.unmatched.length+' ohne passenden Kontobeleg. Noch keine Cash-Verbuchung.</p>':'')+
     (critical.length?'<details open><summary>Zeilen mit Fehlern</summary>'+critical.slice(0,30).map(x=>'<p>'+esc(x.file)+', Zeile '+x.line+': '+esc(x.message)+'</p>').join('')+'</details>':'')+
     (other.length?'<details><summary>Sonstige Depotvorgänge</summary>'+other.slice(0,30).map(x=>'<p>'+esc(x.file)+', Zeile '+x.line+': '+esc(x.message)+'</p>').join('')+'</details>':'')+
     (brokerImport.cashItems.length?'<details><summary>Kontoumsätze (noch nicht verbucht)</summary>'+brokerImport.cashItems.slice(0,30).map(x=>'<p>'+esc(x.date+' · '+x.kind+' · '+x.amount+' · '+x.details)+'</p>').join('')+'</details>':'')+
     '<label class="csv-skip"><input id="csvBrokerConfirm" type="checkbox"> Flatex-Import (Beta): Ich habe die Kauf-/Verkaufsdaten anhand meiner Abrechnungen geprüft. Kontoumsätze, Steuer- und Sondervorgänge werden nicht automatisch übernommen.</label>'+
     '<p class="small-help">Depotumsätze enthalten nicht zwingend alle Spesen und Steuerabzüge. Einstandswerte und realisierte Gewinne bleiben deshalb nach der Übernahme ausdrücklich unbekannt, bis vollständige Abrechnungen vorliegen. Noch kein vollständiger Depotabgleich.</p></div>';
    $('csvBrokerConfirm')?.addEventListener('change',e=>{brokerAccepted=e.target.checked;review();});
    const brokerAccounts=flatexCustodyAccounts(model);
    const accountChoices=brokerAccounts.map(a=>[a.id,(model.providers.find(p=>p.id===a.providerId)?.name||'Flatex')+' · '+a.name]);
    $('csvMapping').innerHTML='<label class="field"><span>Welches Flatex-Depot?</span><select id="csvBrokerAccount">'+options([['','Depot auswählen'],...accountChoices],'')+'</select></label>'+
      (!accountChoices.length?'<p class="small-help">Bitte zuerst unter „Mehr“ einen Flatex-Anbieter und ein Wertpapierdepot anlegen.</p>':'')+
      (brokerImport.cashItems.length?'<label class="csv-skip"><input id="csvBrokerAmountsEUR" type="checkbox"> Die Beträge im hochgeladenen Kontoumsatz-Export sind in EUR ausgewiesen (laut Auszug geprüft).</label><div id="csvBrokerSettlement" role="group" aria-label="Flatex-Abrechnungsabgleich"></div>':'')+
      '<button type="button" class="btn outline" id="csvBackupNow">Backup vor Flatex-Import herunterladen</button><p id="csvBackupStatus" class="small-help">Vor der Übernahme ist eine lokale Sicherung erforderlich.</p>'+
      '<div id="csvBrokerReconcile" role="status"></div>'+
      '<p class="small-help">Wertpapiere werden nur innerhalb des ausgewählten Depots über ihre ISIN zugeordnet. Andere Broker und Depots bleiben geschützt.</p>';
    $('csvBackupNow').addEventListener('click',async event=>{
     const generation=selectionGeneration,button=event.currentTarget;
     const current=()=>generation===selectionGeneration&&editor===importEditor&&$('editDialog').open&&button.isConnected;
     brokerBackupDownloaded=false;button.disabled=true;review();
     try{
      await downloadBeforeImport(flatexBackupName(),false,current);
      brokerBackupDownloaded=true;
      $('csvBackupStatus').textContent='Backup-Download gestartet. Die Datei lokal aufbewahren.';
     }catch(error){
      if(!current())return;
      $('csvBackupStatus').textContent=String(error.message||error);notify(String(error.message||error),true);
     }finally{if(current()){button.disabled=false;review();}}
    });
    $('csvBrokerAccount').addEventListener('change',()=>{positionOverrides={};backfillRequested=false;review();});
    $('csvBrokerAmountsEUR')?.addEventListener('change',e=>{bankEURConfirmed=e.target.checked;review();});
   }else{
    throw Error('Dateiformat nicht unterstützt. Bitte einen Originalexport des Anbieters auswählen.');
   }
   review();
  }catch(error){
   if(generation!==selectionGeneration||editor!==importEditor)return;
   importEditor.submitBlocked=true;parsed=null;brokerImport=null;$('csvBrokerStatus').innerHTML='';$('csvMapping').innerHTML='';
   const failure=(api?'Kraken-JSON':'CSV')+' konnte nicht gelesen werden';
   $('csvReview').textContent=failure+': '+error.message;
   if(!$('csvAnalysisResults').childElementCount)$('csvAnalysisStatus').textContent='';
   $('csvReviewStatus').textContent=failure+'.';
  }finally{if(generation===selectionGeneration&&editor===importEditor)$('csvCancelAnalysis').hidden=true;}
 }
 const dropFiles=files=>{
  for(const id of ['csvFile','csvFlatexDepot','csvFlatexAccount'])$(id).value='';
  void chooseCSV(files);
 };
 onCSVFileDrop($('csvFileDropZone'),dropFiles);
 onCSVFileDrop($('sharedImportHost'),dropFiles);
 $('csvFile').addEventListener('change',event=>{droppedKrakenFiles=[];void chooseCSV(event);});
 $('krakenApiTradesFile').addEventListener('change',chooseCSV);
 $('csvFlatexDepot').addEventListener('change',chooseCSV);
 $('csvFlatexAccount').addEventListener('change',chooseCSV);
 $('csvSource').addEventListener('change',()=>{
  if(detailDocuments.length&&!['flatex-native','kraken-api'].includes($('csvSource').value)){void chooseCSV([],detailDocuments);return;}
  chooseCSV();
 });
 $('csvDownloadAudit').addEventListener('click',()=>{
  if(!brokerImport)return;
  const report=exportFlatexAuditCSV(brokerImport);
  const href=URL.createObjectURL(new Blob([report],{type:'text/csv;charset=utf-8'}));
  const link=document.createElement('a');link.href=href;link.download='FolioLab-Flatex-Pruefbericht.csv';
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(href),500);
 });
}
function openCashMove(positionId,incomingId){
 assertBookingWritable();
 const source=model.positions.find(p=>p.id===positionId),incoming=incomingId&&model.bookings.find(b=>b.id===incomingId);
 if(!source||source.kind!=='cash'||source.currency!=='EUR')throw Error('Ein eigenes EUR-Konto auswählen.');
 const choices=model.positions.filter(p=>p.kind==='cash'&&!p.archived&&!p.wallet?.enabled&&p.currency==='EUR'&&p.accountId!==source.accountId);
 if(!choices.length)throw Error('Zuerst ein weiteres eigenes EUR-Konto erfassen.');
 const accountLabel=p=>[model.providers.find(x=>x.id===p.providerId)?.name,model.accounts.find(x=>x.id===p.accountId)?.name].filter(Boolean).join(' · ');
 const revision=portfolioStore.revision;
 showDialog('Zwischen eigenen Konten umbuchen','GUTHABEN','<p>'+esc((incoming?'Zielkonto: ':'Ausgangskonto: ')+accountLabel(source))+'</p>'+
  '<label class="field"><span>'+(incoming?'Ausgangskonto':'Zielkonto')+'</span><select name="other" required>'+options([['','Konto wählen'],...choices.map(p=>[p.id,accountLabel(p)])],'')+'</select></label>'+
  (incoming?'<p>'+esc(incoming.date+' · '+incoming.quantityExact+' EUR bereits gutgeschrieben. Nur der Ausgang wird ergänzt.')+'</p>':
   field('Betrag in EUR','quantity','','text','required inputmode="decimal"')+field('Buchungsdatum','date',localToday(),'date','required max="'+localToday()+'"')),
  async values=>{
   await portfolioStore.assertCurrent();assertBookingWritable();
   if(revision!==portfolioStore.revision)throw Error('Datenstand geändert. Bitte neu öffnen.');
   const draft=cashMoveDraft(model,{fromId:incoming?values.other:source.id,toId:incoming?source.id:values.other,
    date:incoming?.date||values.date,quantity:incoming?.quantityExact||values.quantity.replace(',','.'),incomingId});
   await saveBookingOperation(draft,'edit',incoming?1:2,'Umbuchung gespeichert');
  });
 $('saveDialog').textContent='Umbuchung bestätigen';
}
function bookingPositionLabel(p){
 return [model.providers.find(provider=>provider.id===p.providerId)?.name,
  model.accounts.find(account=>account.id===p.accountId)?.name,p.name].filter(Boolean).join(' · ');
}
function openBooking({type,positionId}={}){
 const list=model.positions.filter(p=>!p.wallet?.enabled);
 if(!list.length)return assetWizard.open({booking:true,type,kind:type==='deposit'?'cash':undefined});
 const today=new Date().toISOString().slice(0,10);
 // Only an explicit previous choice or a single available position can be preselected.
 const preferred=list.find(p=>p.id===(positionId??model.settings?.lastPositionId))||(list.length===1?list[0]:null);
 let referenceRequest=null, appliedReference=null;
 const commonTypes=['buy','sell','deposit','withdraw','dividend','interest','reward','fee','tax','transfer'];
 const typeOptions='<optgroup label="Häufige Buchungen">'+options(commonTypes.map(k=>[k,TX_TYPES[k]]),type||(preferred?.kind==='cash'?'deposit':'buy'))+'</optgroup>'+
   '<optgroup label="Weitere Vorgänge & Kapitalmaßnahmen">'+options(Object.entries(TX_TYPES).filter(([k])=>k!=='flatex_cancellation'&&!commonTypes.includes(k)),null)+'</optgroup>';
 showDialog('Buchung hinzufügen','BUCHUNGEN',
  '<p class="dialog-intro">Wähle die Position und den Vorgang. FolioLab zeigt nur die dafür benötigten Angaben.</p>'+
  '<label class="field"><span>Position oder Konto</span><select name="positionId" id="bookingPosition" required>'+(preferred?'':'<option value="">Position oder Konto auswählen</option>')+options(list.map(p=>[p.id,list.length===1?p.name:bookingPositionLabel(p)]),preferred?.id)+'</select></label>'+
  '<div class="field-row"><label class="field"><span>Was ist passiert?</span><select name="type" id="bookingType">'+typeOptions+'</select></label>'+
    field('Datum','date',today,'date','required max="'+today+'"')+'</div>'+
  '<div id="bookingQuantityWrap" class="field-row">'+
    field('Stückzahl / Betrag','quantity','','text','required inputmode="decimal" placeholder="z. B. 10"')+
    '<label class="field" id="bookingPriceWrap"><span id="bookingPriceLabel">Kauf-/Verkaufskurs je Stück</span><input name="unitPrice" type="text" inputmode="decimal" placeholder="Ausführungskurs"></label></div>'+
  '<div id="bookingCashWrap" class="hidden"><label class="field"><span>Bezahlung über dieses Konto (optional)</span><select name="cashPositionId" id="bookingCash"></select></label>'+
    '<p class="small-help">Nur auswählen, wenn der Kauf oder Verkauf wirklich über dieses Konto abgerechnet wurde. Sonst bleibt der Zahlungsweg offen.</p></div>'+
  '<details id="bookingFraction" class="advanced-apis hidden"><summary>Abrechnung für einen Aktienbruchteil</summary>'+
    '<p class="small-help">Für den Verkauf des bereits eingebuchten Stückrests. Übertrage Kurswert und EUR-Nettogutschrift vom Beleg. Erfasse die zugehörigen Gebühren und Steuern in EUR.</p>'+
    '<div class="field-row">'+field('Kurswert vor Abzügen in EUR','fractionGrossEUR','','text','inputmode="decimal"')+
    field('Kurswert vor Abzügen in USD','fractionGrossUSD','','text','inputmode="decimal"')+
    field('Abrechnungskurs in USD je EUR','fractionUSDPerEUR','','text','inputmode="decimal"')+
    field('Nettogutschrift in EUR','fractionNetEUR','','text','inputmode="decimal"')+'</div></details>'+
  '<div id="bookingTargetWrap" class="hidden"><label class="field"><span>Zielposition</span><select name="targetPositionId" id="bookingTarget"><option value="">Zielposition auswählen</option>'+options(list.map(p=>[p.id,bookingPositionLabel(p)]),'')+'</select></label>'+
    field('Erhaltene Menge bei Umtausch','targetQuantity','1','text','inputmode="decimal"')+
    '<p class="small-help">Ein Barausgleich oder eine Barabfindung wird nicht automatisch verbucht. Bitte mit der Brokerabrechnung abgleichen.</p></div>'+
  '<div id="bookingRatioWrap" class="hidden"><div class="field-row">'+field('Neue Anteile','ratioNumerator','2','text','inputmode="decimal"')+
    field('Bisherige Anteile','ratioDenominator','1','text','inputmode="decimal"')+'</div>'+
    '<p class="small-help">Beispiel: Beim Split 2:1 erhältst du 2 neue Anteile je altem Anteil. Barausgleich separat prüfen.</p></div>'+
  '<div id="bookingMetadataWrap" class="hidden">'+field('Neuer Ticker','newSymbol','','text','maxlength="32"')+
    field('Neue ISIN','newIsin','','text','maxlength="20"')+'</div>'+
  '<div id="bookingCorrectWrap" class="hidden">'+field('Korrekter neuer Bestand','correctedQuantity','0','text','inputmode="decimal"')+'</div>'+
  '<details class="advanced-apis" id="bookingAdvanced"><summary>Gebühren & Steuern (optional)</summary>'+
    '<div class="field-row">'+field('Gebühren in EUR','feeEUR','0','text','inputmode="decimal"')+
    field('Steuern in EUR','taxEUR','0','text','inputmode="decimal"')+'</div></details>'+
  '<div id="bookingFxWrap" class="hidden"><label class="field"><span>Wechselkurs zum Buchungsdatum (EUR je '+ '<span id="bookingFxCurrency">Fremdwährung</span>'+ ')</span>'+
    '<input name="fxRate" type="text" inputmode="decimal" placeholder="z. B. 0,92"></label>'+
    '<button type="button" class="btn outline booking-fx-button" id="loadHistoricalFx">Referenzkurs abrufen</button>'+
    '<p class="small-help" id="historicalFxNote">Bei Fremdwährungen den damals verwendeten Wechselkurs eintragen. Der Referenzkurs kann vom Brokerkurs abweichen.</p>'+
    '<details class="advanced-apis" id="bookingFxDetails"><summary>Wechselkursdetails</summary>'+
      field('Referenzkursdatum','fxRateDate','','text','readonly')+
      field('Wechselkursquelle','fxSource','','text','readonly')+'</details></div>'+
  '<details class="advanced-apis booking-notes"><summary>Notiz hinzufügen (optional)</summary>'+
    field('Notiz','notes','','text','maxlength="180"')+'</details>',
  async v=>{
   if(appliedReference && (v.date!==appliedReference.date || v.positionId!==appliedReference.positionId))
    throw Error('Bitte den Wechselkurs für dieses Buchungsdatum und diese Anlage erneut bestätigen.');
   if(v.type==='correction')v.targetQuantity=v.correctedQuantity;
   const event=executeTransaction(model,v);

   await save();notify('Buchung gespeichert: '+TX_TYPES[event.type]+'.');
  });
 const form=$('editorForm'),fee=form.elements.feeEUR,tax=form.elements.taxEUR,fx=form.elements.fxRate,price=form.elements.unitPrice;
 const bookingEditor=editor, loadFx=$('loadHistoricalFx'), fxNote=$('historicalFxNote');
 const fxHint=fxNote.textContent;
 let lastType='',lastPosition='';
 function invalidateRequest(){
  referenceRequest=null;
  loadFx.disabled=false;
 }
 function resetFx(){
  fx.readOnly=false;
  form.elements.fractionUSDPerEUR.value='';
  invalidateRequest();
  appliedReference=null;
  const foreign=list.find(p=>p.id===$('bookingPosition').value)?.currency;
  fx.value=foreign && foreign!=='EUR'?'':'1';
  form.elements.fxRateDate.value='';
  form.elements.fxSource.value='';
  fxNote.textContent=fxHint;
 }
 function configure(){
  const type=$('bookingType').value;
  const position=list.find(p=>p.id===$('bookingPosition').value);
  if(position?.kind==='cash'&&['buy','sell'].includes(type)){
   $('bookingType').value='deposit';
  }
  const actual=$('bookingType').value;
  const changed=lastType!==actual||lastPosition!==position?.id;
  const meta=['ticker_change','isin_change','delist'].includes(actual);
  const ratio=actual==='split',correct=actual==='correction',target=['transfer','swap','merger'].includes(actual);
  const trade=['buy','sell'].includes(actual);
  const fraction=$('bookingFraction');
  const showFraction=actual==='sell'&&position?.kind==='stock'&&['EUR','USD'].includes(position.currency)&&units(position.quantityExact??position.quantity)%SCALE>0n;
  fraction.classList.toggle('hidden',!showFraction);
  for(const input of fraction.querySelectorAll('input')){
   const isForeignField=input.name==='fractionGrossUSD'||input.name==='fractionUSDPerEUR';
   const applies=input.name==='fractionNetEUR'||(isForeignField?position?.currency==='USD':position?.currency==='EUR');
   input.closest('label').classList.toggle('hidden',!applies);
   input.disabled=!showFraction||!applies;
   if(changed)input.value='';
  }
  if(changed)fraction.open=false;
  const needsQuantity=!meta&&!ratio&&!correct;
  $('bookingQuantityWrap').classList.toggle('hidden',!needsQuantity);
  $('bookingTargetWrap').classList.toggle('hidden',!target);
  $('bookingTarget').disabled=!target;
  $('bookingTarget').required=target;
  $('bookingRatioWrap').classList.toggle('hidden',!ratio);
  $('bookingCorrectWrap').classList.toggle('hidden',!correct);
  $('bookingMetadataWrap').classList.toggle('hidden',!['ticker_change','isin_change'].includes(actual));
  $('bookingMetadataWrap').querySelector('[name="newSymbol"]').parentElement.classList.toggle('hidden',actual!=='ticker_change');
  $('bookingMetadataWrap').querySelector('[name="newIsin"]').parentElement.classList.toggle('hidden',actual!=='isin_change');
  const cashTransfer=actual==='transfer'&&position?.kind==='cash';
  const priceRequired=trade,priceRelevant=!cashTransfer&&(trade||['swap','merger','transfer','deliver_in','deliver_out','adjust'].includes(actual));
  $('bookingPriceWrap').classList.toggle('hidden',!priceRelevant);
  $('bookingPriceLabel').textContent=trade?'Tatsächlicher Kurs je Stück':'Kurs je Stück (für die Bewertung)';
  price.required=priceRequired;
  price.disabled=cashTransfer;
  if(changed)price.value=trade?'':String(position?.kind==='cash'?1:position?.price??0);
  $('bookingCashWrap').classList.toggle('hidden',!trade);
  $('bookingCash').disabled=!trade;
  if(trade){
   const available=list.filter(p=>p.kind==='cash'&&p.id!==position?.id&&['EUR',position?.currency].includes(p.currency));
   const selected=$('bookingCash').value;
   $('bookingCash').innerHTML=options([['','Kein Konto zuordnen'],...available.map(p=>[p.id,bookingPositionLabel(p)+' · '+p.currency])],available.some(p=>p.id===selected)?selected:'');
  }
  const advanced=$('bookingAdvanced');
  advanced.classList.toggle('hidden',!trade);
  if(trade&&!lastType)advanced.open=false;
  fee.disabled=!trade;tax.disabled=!trade;
  if(!trade){fee.value='0';tax.value='0';}
  const foreign=Boolean(position&&position.currency!=='EUR');
  $('bookingFxWrap').classList.toggle('hidden',!foreign);
  $('bookingFxCurrency').textContent=position?.currency||'Fremdwährung';
  fx.required=Boolean(foreign);
  if(changed)resetFx();
  const quantityInput=$('bookingQuantityWrap').querySelector('[name="quantity"]');
  quantityInput.required=needsQuantity;
  if(!needsQuantity)quantityInput.value='0';
  else if(changed)quantityInput.value='';
  for(const el of $('dialogFields').querySelectorAll('.hidden [required]'))el.required=false;
  lastType=actual;lastPosition=position?.id||'';
 }
 form.elements.fractionUSDPerEUR.addEventListener('input',()=>{
  invalidateRequest();appliedReference=null;
  const quoted=form.elements.fractionUSDPerEUR.value.trim();
  fx.readOnly=Boolean(quoted);loadFx.disabled=Boolean(quoted);
  form.elements.fxRateDate.value='';form.elements.fxSource.value='';
  fx.value='';
  if(quoted){
   try{const rate=units(quoted);if(rate>0n)fx.value=exactDecimal(div(SCALE,rate));}catch{}
  }
  fxNote.textContent=quoted?'Aus dem Abrechnungskurs in USD je EUR berechnet.':fxHint;
 });
 form.elements.date.addEventListener('input',resetFx);
 loadFx.addEventListener('click',async()=>{
  const positionId=$('bookingPosition').value,selected=list.find(p=>p.id===positionId);
  if(!selected||selected.currency==='EUR')return;
  const request={date:form.elements.date.value,positionId};
  referenceRequest=request;
  const current=()=>referenceRequest===request && editor===bookingEditor &&
   form.elements.date.value===request.date && $('bookingPosition')?.value===positionId;
  loadFx.disabled=true;
  try{
   const quote=await historicalExchangeRate(selected.currency,request.date);
   if(!current())return;
   appliedReference=request;
   fx.value=String(quote.rate);
   form.elements.fxRateDate.value=quote.date;
   form.elements.fxSource.value=quote.source+' (Referenz)';
   fxNote.textContent='Referenzkurs vom '+quote.date+' für '+request.date+'. Abweichungen vom Broker-Ausführungskurs möglich.';
  }catch(error){
   if(current())notify('Referenzkurs nicht verfügbar: '+error.message,true);
  }finally{
   if(referenceRequest===request)invalidateRequest();
  }
 });
 fx.addEventListener('input',()=>{
  invalidateRequest();
  appliedReference=null;
  form.elements.fxSource.value='Manuell eingetragen';
  form.elements.fxRateDate.value='';
  $('historicalFxNote').textContent='Manuellen Wechselkurs mit deiner Abrechnung abgleichen.';
 });
 $('bookingType').addEventListener('change',configure);
 $('bookingPosition').addEventListener('change',configure);
 configure();
}
function confirmObjectRemoval(kind,id,{fromDialog=false}={}){
 if(fromDialog&&editor?.dirty&&!confirm('Nicht gespeicherte Änderungen verwerfen und die Löschvorschau öffnen?'))return;
 const opener=fromDialog?dialogOpener:document.activeElement;
 try{openPortfolioRemoval({kind,ids:[id],linked:true});dialogOpener=opener;}catch(error){notify(String(error.message||error),true);}
}
function renderRefreshFrequency(){
 const frequency=refreshFrequency(model.settings.autoRefresh);
 $('autoRefresh').value=frequency;
 $('autoRefreshQuota').classList.toggle('hidden',!['6h','30m'].includes(frequency));
 const badge=$('headRefreshInterval');
 badge.textContent={off:'Manuell',daily:'Täglich','6h':'6 Std.','30m':'30 Min.'}[frequency];
 badge.parentElement.dataset.state=frequency==='off'?'manual':'automatic';
 badge.parentElement.title='Aktualisierungsintervall';
 badge.parentElement.setAttribute('aria-label',badge.textContent+' · Aktualisierungsintervall');
}
async function refreshAll({automatic=false}={}){
 if(busy||saving||editorSubmitting||loadFailure||otherTabChangedPortfolio)return;
 if(!navigator.locks){if(!automatic)notify('Aktualisierung benötigt einen Browser mit Web Locks.',true);return;}
 busy=true;$('refreshAll').disabled=true;
 try{return await navigator.locks.request(REFRESH_LOCK,{ifAvailable:true},async lock=>{
  if(!lock){if(!automatic)notify('Eine Aktualisierung läuft bereits in einem anderen Tab.');return;}
  if(saving||editorSubmitting||loadFailure||otherTabChangedPortfolio)return;
  try{
   await portfolioStore.assertCurrent();
   let attempt=null;
   try{attempt=beginAutoRefresh(localStorage,{frequency:model.settings.autoRefresh,scope:await refreshScope(model),online:navigator.onLine,manual:!automatic});}
   catch(error){if(automatic)throw error;}
   if(automatic&&!attempt)return;
   await refreshSources(attempt);
  }catch(error){notify(error.message,true);}
 });}finally{busy=false;setLoading($('mobileRefreshStatus'),false);setLoading($('priceInfo'),false);$('refreshAll').disabled=false;}
}
async function refreshSources(attempt=null){
 setLoading($('mobileRefreshStatus'),true);
 $('priceInfo').classList.remove('hidden');$('priceInfo').textContent='Kurse und Wallet-Bestände werden abgefragt …';setLoading($('priceInfo'),true);
 const errors=[];let successes=0,saved=false;const now=new Date().toISOString();
 const due=key=>!attempt||attempt.due(key),done=key=>attempt?.success(key);
 try{
  const cryptos=model.positions.filter(p=>p.kind==='crypto'&&(p.coinId||defiLlamaContractKey(p))&&due('quote:'+p.id));
  const securities=model.positions.filter(p=>['etf','stock','fund'].includes(p.kind)&&p.symbol&&due('quote:'+p.id));
  if(cryptos.length){
   let quotes={},primaryFailure='';
   try{quotes=await cryptoPrices(cryptos.map(p=>p.coinId).filter(Boolean),model.settings.coinGeckoKey);}
   catch(e){primaryFailure=String(e.message||e);}
   for(const p of cryptos){
    const item=quotes[p.coinId],price=Number(item?.eur);
    const freshness=coinQuoteFreshness(item);
    let result=null,issue='';
    if(Number.isFinite(price)&&price>0&&freshness.ok){
     result={price,source:'CoinGecko',asOf:item?.last_updated_at?new Date(item.last_updated_at*1000).toISOString():null,
      quality:item?.last_updated_at?'provider-timestamp':'undated'};
    }else{
     issue=primaryFailure||(!freshness.ok?freshness.reason:'CoinGecko lieferte keinen gültigen EUR-Kurs.');
     try{result=await cryptoFallbackQuote(p);}
     catch(e){issue+=' · '+String(e.message||e);}
    }
    if(result){
     p.price=result.price;p.priceExact=String(result.price);
     p.currency='EUR';p.fxRate=1;p.fxRateExact='1';
     p.quoteSource=result.source;p.quoteAsOf=result.asOf;
     p.quoteFetchedAt=now;p.quoteQuality=result.quality;p.updatedAt=now;p.priceStatus=null;successes++;done('quote:'+p.id);
    }else{
     const hint=p.coinId==='sonic'&&String(p.symbol||'').toUpperCase()==='S'?' Prüfe die CoinGecko-ID sonic-3.':'';
     errors.push(p.name+': '+issue.slice(0,150)+hint+' Bisheriger Kurs bleibt erhalten.');
    }
   }
   if(quotes.partialFailures?.length)errors.push('CoinGecko-Teilabruf: '+quotes.partialFailures[0]);
  }
  if(securities.length&&(model.settings.alphaVantageKey||model.settings.marketstackKey||(model.settings.eodhdWorkerEndpoint&&model.settings.eodhdWorkerAccessToken))){
    for(const p of securities){
     try{
      const q=await fetchSecurityQuote(p,model.settings);
      p.price=q.price;p.priceExact=String(q.price);p.quoteSource=q.source;p.quoteAsOf=q.asOf;
      p.quoteFetchedAt=now;p.quoteQuality=q.quality;p.updatedAt=now;p.priceStatus=null;successes++;done('quote:'+p.id);
     }catch(e){errors.push(`${p.symbol}: ${e.message}`);}
    }
  }
  else if(securities.length)errors.push('Wertpapierkurse: Keine nutzbare automatische Quelle eingerichtet.');
  // Daily reference rates are not broker execution prices.
  const fxCache=new Map();
  for(const p of model.positions.filter(x=>x.currency!=='EUR'&&due('fx:'+x.currency))){
   try{
    if(!fxCache.has(p.currency))fxCache.set(p.currency,await exchangeRateQuote(p.currency,''));
    const q=fxCache.get(p.currency);
    p.fxRate=q.rate;p.fxRateExact=String(q.rate);p.fxSource=q.source;p.fxRateDate=q.date;p.fxUpdatedAt=now;successes++;done('fx:'+p.currency);
   }catch(e){errors.push(`${p.currency}/EUR: ${e.message}`);}
  }
  const networkCache=new Map();
  const walletFetch=async(url,opts={})=>{
    const key=String(url)+'|'+String(opts.method||'GET')+'|'+String(opts.body||'');
    if(!networkCache.has(key))networkCache.set(key,fetch(url,opts).catch(e=>{networkCache.delete(key);throw e;}));
    return (await networkCache.get(key)).clone();
  };
  const contractsByChain=new Map();
  for(const p of model.positions.filter(p=>p.kind==='crypto'&&p.wallet?.chain==='erc20'&&p.wallet?.contract&&due('token:'+p.id))){
    const id=Number(p.wallet.chainId||1);if(!contractsByChain.has(id))contractsByChain.set(id,[]);
    contractsByChain.get(id).push(p);
  }
  for(const [chainId,positions] of contractsByChain){
   try{
    const quotes=await evmContractPrices(chainId,positions.map(p=>p.wallet.contract),model.settings.coinGeckoKey);
    for(const p of positions){const rate=Number(quotes[p.wallet.contract.toLowerCase()]?.eur);
     if(rate>0){p.price=rate;p.priceExact=String(rate);p.currency='EUR';p.fxRate=1;p.fxRateExact='1';
      p.quoteSource='CoinGecko Token';p.quoteFetchedAt=now;p.quoteQuality='provider-undated';p.quoteAsOf=null;p.updatedAt=now;p.priceStatus=null;successes++;done('token:'+p.id);}
     else errors.push(p.name+': Kein gültiger Tokenpreis; bisheriger Kurs bleibt erhalten.');}
   }catch(e){errors.push('Tokenpreise: '+e.message);}
  }
  for(const p of model.positions.filter(p=>p.wallet?.enabled&&due('wallet:'+p.id))){
   try{
    const hdScan=p.wallet.chain==='btc-hd'?await scanBitcoinAccount(p.wallet.address,{fetcher:walletFetch,addressType:p.wallet.addressType||'auto'}):null;
    const exactQty=hdScan?.quantityExact??await walletBalanceExact(p.wallet,model.settings,walletFetch);
    updateScannedWalletPosition(p,{chain:p.wallet.chain,quantityExact:exactQty,addressType:hdScan?.addressType},{updatedAt:now,model});successes++;done('wallet:'+p.id);
   }catch(e){errors.push(`${p.name} Wallet: ${e.message}`);}
  }
  if(successes){await save();saved=true;}else render();
  attempt?.finish({saved,complete:successes>0&&errors.length===0,scope:saved?await refreshScope(model):undefined});attempt=null;
  const status=refreshHeadline(successes,errors),details=$('refreshErrorDetails');
  $('priceInfo').textContent=status+' · '+new Date().toLocaleTimeString('de-AT',{hour:'2-digit',minute:'2-digit'});
  $('priceInfo').classList.toggle('refresh-warning',errors.length>0);
  const grouped=refreshFailures(errors);
  details.classList.toggle('hidden',grouped.length===0);
  details.open=false;
  details.innerHTML=grouped.length?'<summary>'+errors.length+' Fehlerdetails anzeigen</summary><div class="refresh-error-list">'+
   grouped.map(x=>'<div><strong>'+x.count+'× '+esc(x.cause)+'</strong><small>Betroffen: '+esc(x.positions.join(', '))+'</small></div>').join('')+'</div>':'';
  if(errors.length)notify(status+' · Details unter „Positionen“.',true);
  else notify(successes?'Portfolio aktualisiert.':'Keine automatischen Kurs- oder Wallet-Quellen eingerichtet.');
 }catch(e){$('priceInfo').textContent='Aktualisierung fehlgeschlagen. Gespeicherten Stand prüfen und später erneut versuchen.';$('priceInfo').classList.add('refresh-warning');$('refreshErrorDetails').classList.add('hidden');notify(e.message,true);}
 finally{try{attempt?.finish();}catch(error){notify('Automatischer Versuchsstand konnte nicht gespeichert werden: '+error.message,true);}}
}
const FULL_BACKUP_OPTION='foliolab-open-backup-include-configuration-v1';
const HISTORY_BACKUP_OPTION='foliolab-open-backup-include-history-v1';
let backupChoiceRevision=0;
function changedBackupChoice(){
 return Object.assign(Error('Backup-Auswahl geändert. Bitte die Auswahl prüfen und erneut manuell sichern.'),{code:'BACKUP_CHOICE_CHANGED'});
}
function includeBackupConfiguration(){return $('fullBackupIncludeSettings')?.checked===true;}
function readDriveConfig(){
 let prefs={};try{prefs=JSON.parse(localStorage.getItem('foliolab-open-drive-backup-settings-v1')||'{}')}catch{}
 return portableDrivePreferences({clientId:prefs.clientId??'',mode:prefs.mode??'off',retention:prefs.retention??3});
}
function legacyImportUndo(){
 const active=currentBookingUndo();
 if(active?.kind!=='import')return;
 const {receipt,...operation}=active;
 return {operation,raw:receipt.before};
}
async function readBackupData(includeHistory=false,source=model){
 const scope={includeHistory,omitRetiredTotals:true};
 let importUndo;
 if(portfolioStore.isIndexedDB){
  ({model:source,importUndo}=await portfolioStore.readForBackup());
 }else importUndo=legacyImportUndo();
 const data=JSON.parse(backup(source,scope));
 if(importUndo){
  const {operation:{id,kind,createdAt,count,immediate,bookingId},raw}=importUndo;
  const before=JSON.parse(backup(safeImport(JSON.parse(raw),{migrate:true}),scope));
  if(before.walletHistory)before.walletHistory=portableWalletHistory(before.walletHistory);
  data.importUndo={version:1,operation:{id,kind,createdAt,count,immediate,bookingId},before};
 }
 return {data,settings:source.settings};
}
function backupConfiguration(settings){
 return {settings,drive:readDriveConfig(),savedBookingFilter:readSavedBookingFilter()};
}
function fullBackupPayload({walletHistory,...data},configuration){
 return createCompleteBackup(data,configuration,walletHistory??null);
}
function decideImportedConfiguration(config){
 if(!config)return null;
 if(!confirm('Diese verschlüsselte Sicherung enthält auch Einstellungen und möglicherweise API-Schlüssel. Sollen diese Einstellungen und Schlüssel auf diesem Gerät wiederhergestellt werden? Vorhandene Einstellungen werden ersetzt. Entfernte FMP-, Twelve-Data- und direkte EODHD-Schlüssel werden nicht wiederhergestellt.'))return null;
 return config;
}
function applyImportedConfiguration(configuration){
 if(!configuration)return;
 writeSavedBookingFilter(configuration.savedBookingFilter);
 const drive=portableDrivePreferences(configuration.drive);
 // Never copy stale folder IDs, session timestamps or OAuth access tokens.
 localStorage.setItem('foliolab-open-drive-backup-settings-v1',JSON.stringify({
  mode:drive.mode,clientId:drive.clientId,retention:drive.retention,
  folderId:'',folderName:'',lastBackupAt:'',cleanupPending:false
 }));
 window.FolioDriveBackup?.reloadRestoredConfiguration?.();
}
function offerFile(file,name){
 const link=document.createElement('a'),url=URL.createObjectURL(file);
 link.href=url;link.download=name;
 document.body.append(link);
 try{link.click();}finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
// Capture the controller generation too. assertCurrent alone cannot detect
// a newer successful save in this same tab during an asynchronous export.
async function exportGuard(){
 const {revision,legacyRaw}=portfolioStore;
 const check=()=>{
  if(loadFailure)throw loadFailure;
  // A rejected write can leave the conflict banner set after reload()
  // has already adopted the current revision. Verify the actual snapshot
  // for read-only downloads. Write, pre-import and Drive guards stay closed.
  if(saving||revision!==portfolioStore.revision||legacyRaw!==portfolioStore.legacyRaw)
   throw Error('Datenstand geändert. Bitte neu laden.');
 };
 const verify=async()=>{check();await portfolioStore.assertCurrent();check();};
 await verify();
 return verify;
}
function projectLocal(source,format){
 const importUndo=portfolioStore.isIndexedDB?undefined:legacyImportUndo();
 // Check stored legacy material too, before any normalization/omissions.
 return projectPlainBackup({raw:backup(source,{includeHistory:true}),importUndo,
  settings:{current:source.settings,stored:portfolioStore.legacyRaw??null}},format);
}
async function plainExport(format,guard){
 const verify=guard??await exportGuard();
 const result=portfolioStore.isIndexedDB&&!portfolioStore.pristine?
  await portfolioStore.readPlainExport(format):projectLocal(model,format);
 await verify();
 return result;
}
async function downloadBookingCSV(){
 try{
  const csv=await plainExport('booking-csv');
  offerFile(new Blob([csv],{type:'text/csv;charset=utf-8'}),'foliolab-buchungen.csv');
  notify(PLAIN_BACKUP_NOTICE);
 }catch(error){notify(error.message,true);}
}
$('readBookingCSV').onclick=()=>openCSVImport({exchange:true,openPicker:true});
$('csvHistory').onclick=()=>{try{openCSVImport({openPicker:true});}catch(error){notify(error.message,true);}};
$('detailedCSVReview').onclick=()=>openDetailedCSVImport();
$('exportBookingCSV').addEventListener('click',downloadBookingCSV);

const flatexBackupName=()=>'FolioLab-Backup-vor-Flatex-'+new Date().toISOString().slice(0,10)+'.json';
async function downloadBeforeImport(name,history,current){
 const verify=await exportGuard();
 const {linked}=await exportScope();
 const data=await plainExport(history?'migration':'json',verify);
 const check=()=>{
  if(!current()||busy||saving||loadFailure||otherTabChangedPortfolio)throw Error('Vorschau geändert. Erneut prüfen.');
 };
 check();
 if(linked){
  if(!confirm(PLAIN_BACKUP_NOTICE+' Unverschlüsselte Sicherung vor dem Import herunterladen?'))
   throw Error('Sicherung abgebrochen. Keine Importfreigabe.');
  await verify();check();
 }
 offerFile(localJSONBackupFile(JSON.stringify(data,null,2)),name);
}
// The public snapshot deliberately excludes the private link list. Never
// derive the storage schema from the visible holdings or optional settings.
async function exportScope(){
 if(!portfolioStore.isIndexedDB||portfolioStore.pristine){
  const undo=legacyImportUndo();
  return {linked:false,hasHistory:Boolean(model.walletHistory||undo&&JSON.parse(undo.raw).walletHistory)};
 }
 const {record,importUndo}=await readPortfolioBackupRecord(portfolioStore.db);
 if(record.revision!==portfolioStore.revision)throw Error('Datenstand geändert. Bitte neu laden.');
 return {linked:record.schemaVersion===3,
  hasHistory:Boolean(JSON.parse(record.raw)?.walletHistory||importUndo&&JSON.parse(importUndo.raw).walletHistory)};
}
async function downloadBackup({rollback=false}={}){
 const verify=await exportGuard();
 const {linked}=await exportScope();
 if(rollback&&linked)throw Error('Für die Rückfallsicherung der Wallet-Verbindungen zuerst ein Backup-Passwort einrichten.');
 const data=await plainExport(rollback?'migration':'json',verify);
 offerFile(localJSONBackupFile(JSON.stringify(data,null,2)),`foliolab-backup-${new Date().toISOString().slice(0,10)}.json`);
 if(rollback)return;
 if(!linked)backupDone();
 notify('JSON-Export erstellt. '+PLAIN_BACKUP_NOTICE);
}
async function encryptedPortfolio({drive=false,rollback=false}={}){
 const verify=await exportGuard(),included=includeBackupConfiguration();
 const history=$('fullBackupIncludeHistory')?.checked===true;
 if(drive&&!model.positions.length&&!model.providers.length&&!model.accounts.length)
  throw Error('Portfolio ist leer. Vorhandene Drive-Backups bleiben erhalten.');
 const {linked,hasHistory}=await exportScope();
 // A linked proof covers portable history on BOTH sides of Undo. A rollback
 // must also cover the previous state. Never override an unchecked option.
 if((linked||rollback)&&hasHistory&&!history)
  throw Error('Für diese Komplettsicherung bitte „Bestätigte Wallet-Historien einschließen“ aktivieren. Die Historie gehört zum geprüften Datenstand.');
 let json;
 if(linked){
  const preferences=included?{drive:readDriveConfig(),savedBookingFilter:readSavedBookingFilter()}:null;
  json=await encryptLinkedPortfolioBackup(portfolioStore.db,{expectedRevision:portfolioStore.revision,preferences});
 }else{
  const {data,settings}=await readBackupData(history);
  const configuration=included?backupConfiguration(settings):null;
  json=await encryptWithBackupPassword(JSON.stringify(fullBackupPayload(data,configuration)));
 }
 await verify();
 if(included!==includeBackupConfiguration()||history!==$('fullBackupIncludeHistory').checked)
  throw changedBackupChoice();
 return json;
}
async function exportEncryptedFile(options){
 const json=await encryptedPortfolio(options);
 offerFile(localJSONBackupFile(json),`foliolab-verschluesselt-${new Date().toISOString().slice(0,10)}.json`);
 if(!options?.rollback)backupDone();
}
function linkedRestoreHint(count){
 return count===0?'Dieses Backup enthält keine Wallet-Verbindungen. Alle vorhandenen Wallet-Verbindungen auf diesem Gerät gehen verloren.':
  count+' gespeicherte Wallet-Verbindungen ersetzen vorhandene Verbindungen.';
}
async function downloadEncryptedBackup(){
 try{
  await exportEncryptedFile();
  notify('Verschlüsseltes Backup heruntergeladen'+(includeBackupConfiguration()?' – inklusive Einstellungen und API-Schlüsseln.':'.'));
 }catch(e){notify(e.message,true)}
}
let backupPasswordEditing=false;
async function refreshBackupPasswordStatus(){
 const label=$('backupPasswordStatus');
 if(!label)return;
 try{
  const available=await hasBackupPassword();
  label.textContent=available?'Backup-Passwort eingerichtet':'Noch kein Backup-Passwort eingerichtet';
  const form=$('backupPasswordForm'),oldField=$('backupOldPasswordField'),change=$('backupChangeToggle'),exportButton=$('exportEncryptedBackup');
  if(form)form.hidden=available&&!backupPasswordEditing;
  if(oldField)oldField.hidden=!available;
  if(change){
   change.hidden=!available;
   change.textContent=backupPasswordEditing?'Abbrechen':'Passwort ändern';
   change.setAttribute('aria-expanded',String(backupPasswordEditing));
   change.setAttribute('aria-controls','backupPasswordForm');
  }
  if(exportButton)exportButton.disabled=!available;
  const saveButton=$('saveBackupPassword');
  if(saveButton)saveButton.textContent=available?'Neues Passwort speichern':'Passwort festlegen';
 }catch(e){
  label.textContent='Backup-Passwort nicht verfügbar: '+String(e.message||e);
  $('exportEncryptedBackup').disabled=true;
 }
}
$('providerOverview').addEventListener('click',event=>{
 const asset=event.target.closest('.asset-jump')?.closest('[data-position-id]')?.dataset.positionId;
 if(!asset)return;
 positionSelecting=false;selectedPositionIds=[];
 history.replaceState({...history.state,returnAsset:asset},'');
 go('positions',{asset});
});
$('positionList').addEventListener('toggle',event=>{
 const node=event.target;
 if(node.matches?.('details.holding-expand')&&node.open)showPositionDetail(node.closest('.position-entry').dataset.positionId);
},true);
$('positionList').addEventListener('click',event=>{
 const rangeButton=event.target.closest('[data-position-range]');
 if(!rangeButton)return;
 const mount=rangeButton.closest('[data-position-detail]');
 if(!mount)return;
 const raw=rangeButton.dataset.positionRange,days=raw==='max'?'max':Number(raw),id=mount.dataset.positionDetail;
 const position=model.positions.find(x=>x.id===id);
 if(!position||!availablePositionPeriods(position,model).includes(days))return;
 positionDetailRanges.set(id,days);
 const popup=rangeButton.closest('.position-period-popover');
 if(popup)closeModal(popup);
 void loadPositionDetail(position,model,mount,{days,reuse:true,esc,money,dateLabel});
});
function priceCSVPositions(){
 return model.positions.filter(p=>['etf','stock','fund'].includes(p.kind));
}
function renderHistoricalPriceCSVTools(chosen=$('priceCSVPosition')?.value||''){
 const root=$('historicalPriceCSVTools');if(!root)return;
 const fromCoverage=window.history.state?.coveragePosition;
 const back=$('returnToCoverage'),previous=back?.dataset.previousPosition??chosen;
 if(fromCoverage&&!back){
  chosen=fromCoverage;
  $('historicalPriceTools').open=true;
 }
 const positions=priceCSVPositions();
 const p=positions.find(p=>p.id===chosen),history=p&&model.priceHistories?.[p.id];
 root.innerHTML='<label class="field"><span>Position für Kurs-CSV</span><select id="priceCSVPosition"><option value="">Position ausdrücklich wählen</option>'+positions.map(p=>'<option value="'+esc(p.id)+'"'+(p.id===chosen?' selected':'')+'>'+esc(p.name+(p.archived?' · archiviert':''))+'</option>').join('')+'</select></label>'+
  '<p class="small-help" id="priceCSVSource" role="status">'+(p?esc((p.isin||p.symbol||'Kennung nicht zugeordnet')+' · '+(p.currency||'Währung nicht bestätigt'))+'<br>'+esc(history?'Quelle: '+history.source+' · '+history.points.length+' Kurse · '+history.currency:'Noch keine lokale Kursquelle für diese Position.'):positions.length?'Wähle die konkrete Position und prüfe Notierung und Handelswährung.':'Noch keine Wertpapierposition vorhanden.')+'</p>'+
  '<div class="button-row"><button type="button" class="btn outline" data-action="import-price-history" data-id="'+esc(p?.id||'')+'"'+(!p?' disabled':'')+'>'+(history?'Lokale Quelle durch Kurs-CSV ersetzen':'Kurs-CSV importieren')+'</button>'+(history?'<button type="button" class="btn outline" data-action="remove-price-history" data-id="'+esc(p.id)+'">Lokale Kursquelle entfernen</button>':'')+'</div>';
 if(fromCoverage){
  const button=document.createElement('button');
  button.id='returnToCoverage';button.type='button';button.className='btn light';
  button.textContent='← Zurück zur Datenabdeckung';
  button.dataset.previousPosition=previous;
  button.addEventListener('click',()=>window.history.back());
  root.append(button);
 }
 $('priceCSVPosition').addEventListener('change',()=>{renderHistoricalPriceCSVTools();$('priceCSVPosition').focus({preventScroll:true});});
}
function openHistoricalPriceCSV(positionId){
 const p=model.positions.find(x=>x.id===positionId);
 if(!p||!['etf','stock','fund'].includes(p.kind))return notify('Nur Wertpapiere können einen CSV-Marktkursverlauf importieren.',true);
 const input=document.createElement('input');
 input.type='file';input.accept='.csv,text/csv,text/plain';input.style.display='none';
 document.body.append(input);
 input.addEventListener('cancel',()=>input.remove(),{once:true});
 input.addEventListener('change',async()=>{
  const file=input.files?.[0];input.remove();
  if(!file)return;
  try{
   if(file.size>1500000)throw Error('CSV-Datei ist zu groß (max. 1,5 MB).');
   const data=parseHistoricalPriceCSV(await file.text(),p);
   const first=data.points[0].date,last=data.points.at(-1).date;
   const msg='Importiere '+data.points.length+' historische Kurse für „'+p.name+'“ ('+(p.symbol||p.isin||'keine Kennung')+', '+data.currency+')?\n'+
    first+' bis '+last+'\n\nBitte bestätige, dass die CSV genau dieselbe Notierung und Handelswährung wie deine Position enthält. '+
    'Diese Kurse werden nur für Diagramme genutzt, nicht für den aktuellen Positionswert oder Buchungen. '+
    (model.priceHistories?.[p.id]?'Der bisherige importierte Kursverlauf wird ersetzt.':'');
   if(!confirm(msg))return;
   model.priceHistories??=Object.create(null);
   const previous=model.priceHistories[p.id];
   model.priceHistories[p.id]=data;
   try{await save();}catch(err){if(previous)model.priceHistories[p.id]=previous;else delete model.priceHistories[p.id];throw err;}
   notify(data.points.length+' Kursdaten lokal importiert. Bitte ein Backup erstellen.');
  }catch(error){notify('Kurs-CSV: '+String(error?.message||error).slice(0,150),true);}
 },{once:true});
 input.click();
}
async function handleActions(e){const button=e.target.closest('[data-action]');if(!button)return;const id=button.dataset.id;switch(button.dataset.action){
 case 'linked-object-bookings':await openLinkedObjectBookings(button);break;
 case 'add-holdings':{
  const account=model.accounts.find(a=>a.id===id);
  if(!id||account)manualHoldings(account)?.open();
  break;
 }
 case 'capture-cash':assetWizard.open({kind:'cash',manualHoldings});break;
 case 'cash-interest':openBooking({positionId:id,type:'interest'});break;
 case 'cash-move':openCashMove(id);break;
 case 'cash-credit-transfer':openCashMove(model.bookings.find(b=>b.id===id)?.positionId,id);break;
 case 'ledger-incoming-valuation':openLedgerIncomingValuation(id);break;
 case 'archive-position':openPositionArchive(id);break;case 'select-positions':positionSelecting=true;renderPositions();focusPositionSelection();break;case 'archive-selected':openSelectedPositionArchive();break;case 'clear-position-selection':selectedPositionIds=[];renderPositions();focusPositionSelection();break;case 'cancel-selection':selectedPositionIds=[];positionSelecting=false;renderPositions();focusPositionSelection();break;case 'preview-removal':openPositionRemoval();break;case 'refresh-quality-sources':{const pending=refreshAll();renderPositions();await pending;if(page==='positions'&&qualityReviewOpen){renderPositions();$('qualityReviewSourceActions').querySelector('button')?.focus({preventScroll:true});}break;}case 'toggle-quality-review':if(qualityReviewOpen)closeQualityReview();else openQualityReview();break;case 'open-quality-review':openQualityReview();break;case 'close-quality-review':closeQualityReview();break;case 'more-quality-review':{const previous=qualityReviewLimit;qualityReviewLimit+=50;renderPositions();const next=$('qualityReviewList').children[previous];(next?.querySelector('button')||$('qualityReviewHeading')).focus({preventScroll:true});next?.scrollIntoView({block:'nearest'});break;}case 'review-legacy-quote':if(!qualityReviewOpen)openQualityReview();$('legacyQuoteAudit').open=true;legacyAuditPerformed=true;renderLegacyQuoteAudit();$('runLegacyQuoteAudit').focus();break;case 'reset-quality-review':reviewKind='all';reviewAccount='';qualityReviewLimit=50;renderPositions();$('qualityReviewKind').focus();break;case 'reset-booking-month':bookingMonth='';$('bookingSearch').value='';bookingLimit=100;renderBookings();$('summaryMonth').focus();break;case 'reset-booking-filters':bookingAccount='';bookingMonth='';$('bookingSearch').value='';$('bookingFilterType').value='';$('bookingArchiveFilter').value='all';bookingLimit=100;renderBookings();$('bookingSearch').focus();break;case 'reset-income-filters':incomeYear='';incomeAccount='';incomeLimit=100;renderBookings();$('incomeYear').focus();break;case 'more-income-lines':incomeLimit+=100;renderBookings();$('incomeRecords').open=true;break;case 'more-annual-positions':incomeLimit+=100;renderBookings();$('annualAttribution').open=true;$('annualPositions').open=true;$('annualPositions').querySelector('summary').focus();break;case 'more-fifo-lines':{const previous=incomeLimit;incomeLimit+=100;renderBookings();$('annualAttribution').open=true;const details=$('annualFifoRecords');details.open=true;details.querySelectorAll('.annual-record summary')[previous]?.focus();break;}case 'booking-purchase-evidence':{
 await portfolioStore.assertCurrent();
 if(!button.isConnected||otherTabChangedPortfolio||loadFailure)return;
 const target=bookingPurchaseEvidence(model,id);
 if(!target)throw Error('Kaufbeleg nicht mehr eindeutig zugeordnet.');
 walletHistoryUI.openPurchaseEvidence(target,button);break;
 }case 'booking-transfer':transferMatchingUI.open(button,{bookingId:id});break;case 'account-transfer-review':case 'transfer-matching':transferMatchingUI.open(button);break;case 'check-cash-balance':openCashBalanceCheck(id);break;case 'booking-history':bookingHistoryUI.open(id,button);break;case 'wallet-history':walletHistoryUI.open(id,button);break;case 'retry-price-chart':showPositionDetail(id,true);break;case 'import-price-history':openHistoricalPriceCSV(id);break;case 'remove-price-history':{if(!model.priceHistories?.[id])break;if(confirm('Nur die für diese Position importierten CSV-Kurse entfernen? Bestand und Buchungen bleiben unverändert.')){const previous=model.priceHistories[id];delete model.priceHistories[id];try{await save();}catch(err){model.priceHistories[id]=previous;notify(err.message,true);break;}notify('Importierten Kursverlauf entfernt.');}break;}case 'more-listing-review':listingReviewLimit+=50;renderPositions();break;case 'more-positions':positionLimit+=100;renderPositions();break;case 'more-bookings':bookingLimit+=100;renderBookings();break;case 'start-booking':openBooking();break;case 'start-csv':openCSVImport({openPicker:true});break;case 'view-account':filter='account:'+id;go('positions');break;case 'history-positions':go('positions');break;case 'start-wizard':assetWizard.open({accountId:positionAccountContext()});break;case 'start-provider':go('more');openAccount();break;case 'start-wallet':openWalletImport();break;case 'start-csv-import':openCSVImport({openPicker:true});break;case 'start-import':$('backupFile').click();break;case 'start-drive':openDriveSettings();break;case 'date-legacy-opening':openLegacyOpeningDate(id);break;case 'edit-position':openPosition(model.positions.find(x=>x.id===id));break;case 'delete-position':confirmObjectRemoval('position',id);break;case 'edit-provider':openProvider(model.providers.find(x=>x.id===id));break;case 'edit-account':openAccount(model.accounts.find(x=>x.id===id));break;case 'delete-account':confirmObjectRemoval('account',id);break;case 'delete-provider':{if(model.positions.some(p=>p.providerId===id)||model.accounts.some(a=>a.providerId===id))return notify('Dieser Anbieter besitzt noch Konten oder Positionen.',true);if(confirm('Anbieter wirklich löschen?')){model.providers=model.providers.filter(x=>x.id!==id);if(filter===id)filter='all';await save();}break;}
}}
// Only explicit successful model replacements discard API drafts. Ordinary
// render/save paths must keep the user's unfinished form values.
function syncApiSettingsForm(){
 const form=$('apiSettings');
 for(const key of ['securitySource','alphaVantageKey','marketstackKey','coinGeckoKey','etherscanKey','binplorerKey','publicInstrumentEndpoint','eodhdWorkerEndpoint','eodhdWorkerAccessToken']){
  const field=form.elements.namedItem(key);
  if(field)field.value=model.settings[key]||(key==='securitySource'?'auto':'');
 }
 for(const key of ['alphaVantageKey','marketstackKey','coinGeckoKey','etherscanKey','binplorerKey','eodhdWorkerAccessToken']){
  const field=form.elements.namedItem(key);
  if(field?.type==='text')field.closest('.credential-control')?.querySelector('.credential-toggle')?.click();
 }
 const rpc=$('solanaRpc');
 if(rpc?.type==='text')rpc.closest('.credential-control')?.querySelector('.credential-toggle')?.click();
}
function initEvents(){
 $('walletSourceActions').addEventListener('click',event=>{
  const button=event.target.closest('[data-wallet-position]');
  if(!button)return;
  if(portfolioStore.isIndexedDB&&walletSourceState?.revision!==portfolioStore.revision)return;
  const choice=walletSourceChoices(walletSourceState?.ids||new Set()).find(row=>row?.p.id===button.dataset.walletPosition);
  if(Boolean(choice?.target)!==button.hasAttribute('data-local-wallet'))return;
  if(!choice||loadFailure||otherTabChangedPortfolio||$('editDialog').open||!canOpenModal($('editDialog')))return;
  if(choice.target){void openWalletLink(choice);return;}
  openPosition(choice.p);
  if(!choice.p.wallet?.enabled){
   const select=$('walletChain');
   select.prepend(new Option('Netzwerk auswählen',''));
   select.value=choice.chain;
   $('chainIdField').querySelector('input').value=choice.chain==='evm'?'1':'';
   refreshPosForm();
  }
  $('positionWalletMore').open=true;
  $('walletEnabled').focus();
 });
 window.addEventListener('online',syncPortfolioState);
 window.addEventListener('offline',syncPortfolioState);
 bindOriginalRescue();
 // Long press = existing Verwalten mode plus the pressed row only; short tap keeps its normal action.
 const focusSelected=(root,attr,id)=>{
  const target=[...root.querySelectorAll('['+attr+']')].find(el=>el.getAttribute(attr)===id);
  if(!target)return;
  target.focus({preventScroll:true});
  // Selection tools inserted above the row can push it behind the fixed navigation.
  const rect=target.getBoundingClientRect(),nav=$('mobileNav').getBoundingClientRect();
  if(rect.bottom>(nav.height?nav.top:innerHeight)||rect.top<Math.max(0,$('mobileHeader').getBoundingClientRect().bottom))
   target.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
 };
 attachRowLongPress($('positionList'),{rowSelector:'.position-entry',idOf:row=>row.dataset.positionId,enabled:()=>!positionSelecting&&page==='positions',onLongPress:id=>{
  positionSelecting=true;selectedPositionIds=[];renderPositions();
  try{selectedPositionIds=updatePositionSelection(model,[],{type:'toggle',id});}catch(error){notify(error.message,true);}
  renderPositions();focusSelected($('positionList'),'data-position-select',id);
 }});
 attachRowLongPress($('bookingList'),{rowSelector:'.booking-management-row',idOf:row=>row.dataset.bookingId,enabled:()=>!bookingSelecting&&page==='bookings',onLongPress:id=>{
  bookingSelecting=true;selectedBookingIds=[];renderBookings();
  try{selectedBookingIds=updateBookingSelection(model,[],{type:'toggle',id});}catch(error){notify(error.message,true);}
  renderBookings();focusSelected($('bookingList'),'data-booking-select',id);
 }});
 $('bookingArchiveFilter').addEventListener('change',()=>{bookingLimit=100;renderBookings();});
 $('bookingList').addEventListener('click',e=>{const button=e.target.closest('[data-booking-row-action]');if(!button||button.disabled)return;try{const id=button.dataset.id,action=button.dataset.bookingRowAction;if(action==='remove-direct'){void changeBookingDirect(button,e).catch(error=>notify(error.message,true));return;}if(action==='edit-direct')openDirectBookingEdit(id);else if(action==='archive')openBookingArchive([id],!(model.bookingPresentation?.archivedIds||[]).includes(id));else openBookingChange(action,[id]);}catch(error){notify(error.message,true);}});
 $('bookingList').addEventListener('change',e=>{const input=e.target.closest('[data-booking-select]');if(!input||!bookingSelecting)return;try{selectedBookingIds=updateBookingSelection(model,selectedBookingIds,{type:'toggle',id:input.dataset.bookingSelect});renderBookingManagement();}catch(error){notify(error.message,true);}});
 $('bookingManagementTools').addEventListener('change',e=>{if(e.target.id!=='bookingSelectFiltered'||!bookingSelecting)return;try{selectedBookingIds=updateBookingSelection(model,selectedBookingIds,{type:'cycle',pageIds:bookingMatchingIds.slice(0,bookingLimit),matchingIds:bookingMatchingIds});renderBookings();$('bookingSelectFiltered').focus();}catch(error){notify(error.message,true);}});
 const handleBookingManagement=e=>{const b=e.target.closest('[data-booking-manage]');if(!b)return;try{
  const action=b.dataset.bookingManage;
  if(action==='undo'){openBookingUndo();return;}
  if(['notes','edit','remove'].includes(action)){openBookingChange(action);return;}
  if(action==='archive'){const archived=new Set(model.bookingPresentation?.archivedIds||[]);if(selectedBookingIds.some(id=>archived.has(id))&&selectedBookingIds.some(id=>!archived.has(id)))throw Error('Aktive und archivierte Buchungen getrennt auswählen.');openBookingArchive([...selectedBookingIds],!selectedBookingIds.every(id=>archived.has(id)));return;}
  if(action==='select')bookingSelecting=true;
  if(action==='cancel'){bookingSelecting=false;selectedBookingIds=[];}if(action==='clear')selectedBookingIds=[];
   renderBookings();($('bookingSelectFiltered')||$('bookingListHead').querySelector('[data-booking-manage]')||$('bookingTransferAction'))?.focus();
 }catch(error){notify(error.message,true);}};
 $('bookingManagementTools').addEventListener('click',handleBookingManagement);
 $('bookingListHead').addEventListener('click',handleBookingManagement);
 $('importBatchSelect').addEventListener('change',event=>{$('previewImportBatch').disabled=!event.target.value;});
 $('previewImportBatch').addEventListener('click',()=>{try{openImportBatchUndo($('importBatchSelect').value);}catch(error){notify(error.message,true);}});
 $('undoBookingAction').addEventListener('click',event=>void undoBookingAction(currentBookingUndo()?.id,event));
 for(const id of ['positionUndo','accountUndo'])$(id).querySelector('button').addEventListener('click',event=>void undoBookingAction(currentBookingUndo()?.id,event));
 document.addEventListener('click',event=>{
  const link=event.target.closest('[data-linked-detail]');
  if(!link||event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  event.preventDefault();
  const fromDialog=$('dialogFields').contains(link);
  if(fromDialog&&!closeDialog({force:true}))return;
  go(linkedDetailPages[link.dataset.linkedDetail],{section:link.hash});
  if(fromDialog)dialogOpener=document.activeElement;
 });

 $('positionSelectionTools').addEventListener('change',event=>{
  if(event.target.id!=='positionSelectFiltered'||!positionSelecting)return;
  try{selectedPositionIds=updatePositionSelection(model,selectedPositionIds,{type:'cycle',pageIds:positionMatchingIds.slice(0,positionLimit),matchingIds:positionSelectionScope()});renderPositions();focusPositionSelection();}catch(error){notify(error.message,true);renderPositionSelection();}
 });
 $('positionList').addEventListener('change',event=>{
  const input=event.target.closest('[data-position-select]');if(!input||!positionSelecting)return;
  try{selectedPositionIds=updatePositionSelection(model,selectedPositionIds,{type:'toggle',id:input.dataset.positionSelect});renderPositionSelection();}catch(error){input.checked=false;notify(error.message,true);}
 });
$('resolveListings').addEventListener('click',openListingReview);$('addProvider').addEventListener('click',()=>{if(model.providers.length)openProvider();});$('addAccount').addEventListener('click',()=>openAccount());
$('addWizard').addEventListener('click',()=>assetWizard.open({
 accountId:positionAccountContext(),
 manualHoldings:(account,cashOnly)=>manualHoldings(account,cashOnly,{fromPositions:true})
}));
$('addWallet').addEventListener('click',()=>openWalletImport({accountId:positionAccountContext()}));$('addBooking').addEventListener('click',()=>openBooking());onCSVFileDrop($('bookingsPage'),files=>{
 if($('editDialog').open)return;
 try{$('openCSVImport').focus({preventScroll:true});openCSVImport({files});}catch(error){notify(error.message,true);}
});$('openCSVImport').addEventListener('click',()=>{try{openCSVImport({openPicker:true});}catch(error){notify(error.message,true);}});$('refreshAll').addEventListener('click',refreshAll);
 const markEditorDirty=event=>{
  if(editor&&!editor.readOnly&&!editor.nativeCSVPreview&&!event.target.closest('[data-interest-preview]')&&event.target.matches('input, select, textarea'))editor.dirty=true;
 };
 $('dialogFields').addEventListener('input',markEditorDirty);
 $('dialogFields').addEventListener('change',markEditorDirty);
 $('editorForm').addEventListener('submit',async e=>{
  e.preventDefault();if(!editor||editor.setup||saving||editorSubmitting)return;
  editorSubmitting=true;
  const button=$('saveDialog');button.disabled=true;
  const f=new FormData(e.currentTarget),v=Object.fromEntries(f.entries());
  $('dialogError').textContent='';$('dialogError').classList.add('hidden');
  try{const result=await editor.onSave(v);if(result!==false)closeDialog({force:true});}
  catch(err){
   const feedback=$('dialogError');
   feedback.textContent=(editor?.readOnly?'Prüfung nicht möglich: ':'Änderung nicht gespeichert: ')+String(err.message||err);
   feedback.classList.remove('hidden');
   feedback.tabIndex=-1;
   feedback.focus({preventScroll:true});
   feedback.scrollIntoView({block:'nearest'});
  }
  finally{editorSubmitting=false;button.disabled=Boolean(loadFailure||editor?.submitBlocked);}
 });document.addEventListener('click',e=>{void handleActions(e).catch(err=>notify(String(err.message||err),true));});
$('positionFilters').addEventListener('click',e=>{
 const b=e.target.closest('[data-filter]');
 if(!b)return;
 filter=b.dataset.filter;reviewKind='all';reviewAccount='';positionLimit=100;renderPositions();
 if(isNonPointerActivation(e))$('positionFilters').querySelector('[aria-pressed=true]')?.focus();
});
settlementToggle.addEventListener('change',()=>{
 showSettlements=settlementToggle.checked;
 try{sessionStorage.setItem(settlementKey,showSettlements?'1':'0');}catch{/* tab memory only */}
 filter='all';positionKind='';positionLimit=100;
 positionSelecting=false;selectedPositionIds=[];
 render();
});
$('qualityReviewKind').addEventListener('change',e=>{reviewKind=e.target.value;qualityReviewLimit=50;renderPositions();});$('qualityReviewAccount').addEventListener('change',e=>{reviewAccount=e.target.value;qualityReviewLimit=50;renderPositions();$('qualityReviewAccount').focus({preventScroll:true});});$('positionSearch').addEventListener('input',()=>{positionLimit=100;renderPositions();});$('positionValueFilter').addEventListener('input',e=>{positionValueFilterRaw=e.target.value;try{positionValueFilterExact=positionValueThreshold(positionValueFilterRaw);positionValueFilterError='';}catch(error){positionValueFilterError=error.message+' Die bisherige Anzeigegrenze bleibt aktiv.';}positionLimit=100;renderPositions();});$('positionSort').addEventListener('change',()=>{positionLimit=100;renderPositions();});$('positionArchiveFilter').addEventListener('change',e=>{positionArchiveView=e.target.value;positionLimit=100;renderPositions();});$('bookingIncome').addEventListener('change',e=>{const id=e.target.id;if(id==='incomeYear'||id==='incomeAccount'){if(id==='incomeYear')incomeYear=e.target.value;else incomeAccount=e.target.value;incomeLimit=100;renderBookings();$(id).focus({preventScroll:true});}});$('bookingSearch').addEventListener('input',()=>{bookingLimit=100;renderBookings();});$('bookingFilterType').addEventListener('change',()=>{bookingLimit=100;renderBookings();});$('chartPeriods').addEventListener('click',e=>{
  const calendar=e.target.closest('[data-open-history-calendar]');
  if(calendar){
   historyOptionsDialog.close({restoreFocus:false});
   historyCalendarDialog.show(historyOptionsDialog.trigger);
   return;
  }
  const b=e.target.closest('[data-range]');
  if(b){range=b.dataset.range;calendarSelection=[];historyOptionsDialog.close();renderHistory();}
 });
 $('historyCalendarPrev').addEventListener('click',()=>shiftHistoryCalendar(-1));
 $('historyCalendarNext').addEventListener('click',()=>shiftHistoryCalendar(1));
 $('historyExpandPeriod').addEventListener('click',()=>{
 range='all';calendarSelection=[];renderHistory();
 $('chartPeriods').querySelector('[data-range="all"]').focus({preventScroll:true});
});
 $('historyCalendarReset').addEventListener('click',()=>{calendarSelection=[];range='all';historyCalendarDialog.close();renderHistory();});
 $('historyBasis').addEventListener('change',e=>selectHistoryBasis(e.target.value));
 $('historyChartStyle').addEventListener('change',e=>{historyChartStyle=e.target.value;renderHistory();});
 $('historyEstimates').addEventListener('change',renderHistory);
 $('historyChart').addEventListener('click',e=>{
  if(e.target.closest('a[data-go="bookings"]')&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&e.button===0){
   e.preventDefault();go('bookings',{focusTitle:true});
  }else if(e.target.closest('[data-history-show-model]')){
   selectHistoryBasis('model');$('historyChart').querySelector('.chart-plot')?.focus();
  }
 });
 $('instrumentAllocation').addEventListener('toggle',event=>{
  if(event.target!==$('instrumentAllocation'))return;
  instrumentLimit=50;renderConcentration();
 });
 $('instrumentAllocationBody').addEventListener('toggle',event=>{
  const details=event.target;
  if(!details.open||!details.hasAttribute('data-instrument-index'))return;
  const row=concentration?.rows[Number(details.dataset.instrumentIndex)];
  if(!row)return;
  const accounts=new Map(model.accounts.map(a=>[a.id,a.name])),providers=new Map(model.providers.map(p=>[p.id,p.name]));
  details.querySelector('ul').innerHTML=row.members.map(({position:p,value})=>'<li>'+esc([p.name,providers.get(p.providerId),accounts.get(p.accountId),p.archived?'archiviert':''].filter(Boolean).join(' · '))+' · '+esc(instrumentValueLabel(value,money))+'</li>').join('');
 },true);
 $('instrumentAllocationBody').addEventListener('click',event=>{
  if(!event.target.closest('[data-more-instruments]'))return;
  const previous=instrumentLimit;instrumentLimit+=50;renderConcentration();
  $('instrumentAllocationBody').querySelector('[data-instrument-index="'+previous+'"] summary')?.focus();
 });
 $('benchmarkPeriods').addEventListener('click',event=>{
  const button=event.target.closest('button[data-benchmark-range]');
  if(!button)return;
  range=button.dataset.benchmarkRange;
  calendarSelection=[];
  renderHistory();
 });
 $('benchmarkCalendar').addEventListener('click',event=>historyCalendarDialog.show(event.currentTarget));
 $('benchmarkCoverageLinks').addEventListener('click',event=>{
  const link=event.target.closest('[data-benchmark-section]');
  if(link)followSectionLink(event);
 });
 $('localBenchmarkSelect').addEventListener('change',event=>{
  benchmarkSelection=event.target.value;
  renderLocalBenchmark(selectedHistoryPeriod(wealthView().projection.days));
 });
 $('localBenchmarkImport').addEventListener('submit',async event=>{
  event.preventDefault();
  if(benchmarkWriting)return;
  const file=$('localBenchmarkFile').files[0],status=$('localBenchmarkImportStatus'),button=event.submitter;
  const control=$('localBenchmarkControl').files[0];
  if(!file||file.size>1500000||control?.size>1500000){status.textContent='Wähle je Datei eine Referenz-CSV bis 1,5 MB.';return;}
  benchmarkWriting=true;
  status.textContent='';
  if(button)button.disabled=true;
  try{
   const [text,check]=await Promise.all([file.text(),control?.text()]);
   if(file!==$('localBenchmarkFile').files[0]||control!==$('localBenchmarkControl').files[0])
    throw Error('Dateiauswahl geändert. Bitte erneut importieren.');
   const reference=parseLocalBenchmarkCSV(text,{control:check});
   const id=localBenchmarkId(reference),series=model.localBenchmarks??[];
   const existing=series.find(row=>localBenchmarkId(row)===id);
   if(existing&&JSON.stringify(existing)!==JSON.stringify(reference)){
    status.textContent='Diese Referenz enthält abweichende Werte. Entferne die vorhandene Referenz oder importiere die Alternative unter einem anderen Namen.';
    return;
   }
   if(!existing)await save({...model,localBenchmarks:validateLocalBenchmarks([...series,reference])},{resetFilter:false});
   benchmarkSelection=id;
   renderLocalBenchmark(selectedHistoryPeriod(wealthView().projection.days));
   event.target.reset();
   status.textContent=(existing?'Referenz bereits vorhanden.':'Referenz lokal gespeichert.')+
    (control?' VWCE-Abgleich: '+reference.points.length+' übereinstimmende Xetra-Handelstage vom '+
     reference.points[0].date+' bis '+reference.points.at(-1).date+'. Herkunft nicht verifiziert.':'');
  }catch(error){status.textContent=error.message;}finally{
   benchmarkWriting=false;
   if(button)button.disabled=false;
  }
 });
 $('localBenchmarkRemove').addEventListener('click',async event=>{
  if(benchmarkWriting)return;
  const id=$('localBenchmarkSelect').value;
  if(!id)return;
  const button=event.currentTarget,status=$('localBenchmarkImportStatus');
  benchmarkWriting=true;
  button.disabled=true;
  try{
   await save({...model,localBenchmarks:model.localBenchmarks.filter(row=>localBenchmarkId(row)!==id)},{resetFilter:false});
   benchmarkSelection=null;
   renderLocalBenchmark(selectedHistoryPeriod(wealthView().projection.days));
   $('localBenchmarkSelect').focus();
   status.textContent='Referenz entfernt.';
  }catch(error){status.textContent=error.message;}finally{benchmarkWriting=false;button.disabled=false;}
 });
 $('riskDisclosure').addEventListener('toggle',renderHistory);
 $('compareCapital').addEventListener('change',renderHistory);
 $('historyCalendarGrid').addEventListener('click',e=>{
  const day=e.target.closest('[data-calendar-day]')?.dataset.calendarDay;if(!day)return;
  if(calendarSelection.length!==1)calendarSelection=[day];
  else{calendarSelection=[calendarSelection[0],day].sort();range='calendar';historyCalendarDialog.close();}
  renderHistory();
  if($('historyCalendarPanel').open)$('historyCalendarGrid').querySelector('[data-calendar-day="'+day+'"]')?.focus({preventScroll:true});
 });
  $('exportBackup').addEventListener('click',()=>void downloadBackup().catch(error=>notify(String(error.message||error),true)));$('exportEncryptedBackup').addEventListener('click',downloadEncryptedBackup);
  const passwordPanel=$('backupPasswordSetup'),passwordMount=$('backupPasswordMount');
  const updatePasswordPanel=()=>{
    if(passwordPanel.open){
      if(!passwordMount.firstChild){
        passwordMount.append($('backupPasswordFields').content.cloneNode(true));
        installCredentialVisibility(passwordMount);
      }
    }else{
      backupPasswordEditing=false;
      passwordMount.replaceChildren();
    }
    void refreshBackupPasswordStatus();
  };
  passwordPanel.addEventListener('toggle',updatePasswordPanel);
  $('backupChangeToggle').addEventListener('click',async()=>{
    backupPasswordEditing=!backupPasswordEditing;
    for(const id of ['backupPassword','backupPasswordConfirm','backupOldPassword'])$(id).value='';
    await refreshBackupPasswordStatus();
    if(backupPasswordEditing)$('backupPassword')?.focus();
  });
  passwordMount.addEventListener('click',async event=>{
    if(event.target.id!=='saveBackupPassword')return;
    const input=$('backupPassword'),confirmInput=$('backupPasswordConfirm'),old=$('backupOldPassword'),button=$('saveBackupPassword');
    button.disabled=true;
    try{
      const result=await configureBackupPassword(input.value,confirmInput.value,old.value);
      backupPasswordEditing=false;
      notify(result.changed?'Passwort geändert. Ältere Backups benötigen weiterhin das bisherige Passwort.':'Backup-Passwort eingerichtet.');
      await refreshBackupPasswordStatus();
      await window.FolioDriveBackup?.refreshVaultStatus?.();
    }catch(error){notify(String(error.message||error),true)}
    finally{input.value='';confirmInput.value='';old.value='';button.disabled=false;}
  });
  const fullOption=$('fullBackupIncludeSettings');
  const historyOption=$('fullBackupIncludeHistory');
  // Even a change followed by a reversal invalidates an in-flight upload.
  for(const option of [fullOption,historyOption])option.addEventListener('change',()=>backupChoiceRevision++);
  historyOption.checked=localStorage.getItem(HISTORY_BACKUP_OPTION)==='true';
  historyOption.addEventListener('change',()=>{
    try{
      localStorage.setItem(HISTORY_BACKUP_OPTION,historyOption.checked?'true':'false');
      notify(historyOption.checked?'Bestätigte Wallet-Historien werden künftig in verschlüsselten Backups mitgesichert.':'Wallet-Historien werden aus neuen verschlüsselten Backups ausgeschlossen.');
    }catch{
      historyOption.checked=!historyOption.checked;
      notify('Backup-Auswahl konnte nicht gespeichert werden. Die bisherige Auswahl bleibt bestehen.',true);
    }
  });
  fullOption.checked=localStorage.getItem(FULL_BACKUP_OPTION)==='true';
  fullOption.addEventListener('change',()=>{
    localStorage.setItem(FULL_BACKUP_OPTION,fullOption.checked?'true':'false');
    notify(fullOption.checked?'Vollständige verschlüsselte Backups enthalten künftig auch Einstellungen und Zugangsschlüssel.':'Einstellungen und API-Schlüssel werden wieder aus neuen Backups ausgeschlossen.');
  });
  configureModal($('restoreProgress'),{beforeClose:()=>false});
  updatePasswordPanel();$('importBackup').addEventListener('click',()=>$('backupFile').click());$('backupFile').addEventListener('change',async e=>{
 const file=e.target.files?.[0];e.target.value='';
 const restoreStatus=$('backupStatus');
 if(!file||restoreStatus.classList.contains('lab-loading'))return;
 const targetRevision=portfolioStore.revision;
 restoreStatus.textContent='Sicherung wird wiederhergestellt …';setLoading(restoreStatus,true);
 let restoreCommitted=false;
 let followUp='Abschlussanzeige';
 try{
  assertLocalBackupFileSize(file.size);
  const text=await file.text();
  let parsed=JSON.parse(text),v2Envelope=null,password='',legacyEncrypted=false;
  if(loadFailure&&!recoveryDownloaded)throw Error('Zuerst die Originaldaten sichern und die gespeicherte Datei bestätigen.');
  if(isPasswordBackup(parsed)){
    password=prompt('Backup-Passwort für diese Sicherung:');
    if(password===null)return;
    v2Envelope=parsed;
    parsed=JSON.parse(await decryptPasswordBackup(parsed,password));
  }else if(parsed?.format&&isEncryptedBackup(parsed)){
    password=prompt('Passwort für diese ältere Sicherung:');
    if(password===null)return;
    parsed=JSON.parse(await decryptBackup(parsed,password));
    legacyEncrypted=true;
  }else if(parsed?.format&&parsed.format===ORIGINAL_RESCUE_FORMAT){
    throw Error('Dieses Rettungsarchiv ist nur zur separaten Prüfung bestimmt. Bitte ein Portfolio-Backup auswählen.');
  }else if(parsed?.kind===COMPLETE_BACKUP_KIND){
    throw Error('Ein vollständiges Backup darf nur in verschlüsselter Form importiert werden.');
  }
  const linked=v2Envelope&&parsed?.kind===COMPLETE_BACKUP_KIND&&parsed.backupVersion===2?
   await openLinkedPortfolioBackup(text,password):null;
  if(linked&&(loadFailure||!portfolioStore.isIndexedDB))throw Error('Diese Sicherung benötigt einen intakten IndexedDB-Speicher. Bitte ein leeres Profil verwenden.');
  const unpacked=linked?{data:linked.portfolio,configuration:linked.configuration}:parsed?.kind===COMPLETE_BACKUP_KIND
    ?unpackCompleteBackup(parsed):{data:parsed,configuration:null};
  const importReport={};
  const imported=safeImport(unpacked.data,{migrate:true,report:importReport});
  const loss=model?.holdingObservations&&!retainsObservations(model,imported)?' Auch bestätigte Bestandsnachweise gehen dabei verloren.':'';
  const protection=model.etfPlans||imported.etfPlans?etfRestoreHint(model,imported):'';
  const connectionHint=linked?' '+linkedRestoreHint(linked.linkCount)+' Es erfolgt keine Wallet-Abfrage.':
   !v2Envelope&&!legacyEncrypted?' '+(imported.positions.some(p=>p.wallet?.enabled)?
    'Diese ältere Datei enthält Wallet-Daten. Prüfe die Verbindungen vor der nächsten Abfrage.':PLAIN_BACKUP_NOTICE):'';
  if(!confirm('Backup mit '+imported.positions.length+' Positionen und '+imported.providers.length+' Anbietern wiederherstellen? Der aktuelle Datenbestand wird ersetzt.'+loss+protection+connectionHint))return;
  const configuration=decideImportedConfiguration(unpacked.configuration);
  openModal($('restoreProgress'));
  if(loadFailure&&!portfolioStore.isIndexedDB)throw Error('Der beschädigte lokale Speicher bleibt gesperrt. Bitte das Portfolio-Backup in einem leeren Profil wiederherstellen.');
  if(loadFailure&&portfolioStore.isIndexedDB){
    if(!recoveryDownloaded)throw Error('Zuerst das Rettungsarchiv sicher speichern und bestätigen.');
    imported.settings={...(configuration?.settings??defaultSettings()),allocationPlan:imported.settings.allocationPlan};
    await portfolioStore.recoverFromBackup(imported,recoveryOriginal,unpacked.data.importUndo,{confirmedRestore:true});
    restoreCommitted=true;
    if(v2Envelope){followUp='Backup-Passwort';await adoptBackupPassword(v2Envelope,password);}
    followUp='Einstellungen und Abschlussanzeige';
    if(configuration)applyImportedConfiguration(configuration);
    location.reload();return;
  }
  imported.settings={...(configuration?.settings??model.settings),allocationPlan:imported.settings.allocationPlan};
  if(portfolioStore.revision!==targetRevision)throw Error('Portfolio wurde inzwischen geändert. Bitte Wiederherstellung erneut starten.');
  await save(imported,{csvImport:null,importUndo:unpacked.data.importUndo,confirmedRestore:true,plainRestore:!linked,
   linkedRestore:linked?{text,password,expectedRevision:targetRevision,restoreSettings:Boolean(configuration)}:null});
  restoreCommitted=true;loadFailure=null;
  const revision=portfolioStore.revision,legacyRaw=portfolioStore.legacyRaw;
  let stepHint='Backup-Passwort unter „Mehr“ prüfen.',warning='';
  try{
   if(v2Envelope){
    await adoptBackupPassword(v2Envelope,password);
    await refreshBackupPasswordStatus();
    await window.FolioDriveBackup?.refreshVaultStatus?.();
   }
   if(configuration){
    stepHint='Gespeicherten Filter und Drive-Einstellungen prüfen.';
    applyImportedConfiguration(configuration);
   }
  }catch(error){
   warning=stepHint+' '+String(error?.message||error);
  }
  // Another tab can save after our commit, even while the vault is finishing.
  // Publish its canonical model and matching revision together before enabling exports.
  try{model=await portfolioStore.reload();}
  catch(error){loadFailure=new RestoreReadbackError(error,warning);throw loadFailure;}
  finally{render();}
  const advanced=revision!==portfolioStore.revision||legacyRaw!==portfolioStore.legacyRaw;
  const changes=advanced?' Spätere Änderungen aus einem anderen Tab sind enthalten.':'';
  if(warning){
   notify('Finanzdaten wiederhergestellt.'+changes+' '+warning+' Portfolio nicht erneut importieren.',true);
   return;
  }
  if(configuration)syncApiSettingsForm();
  notify((importReport.message||'Backup wiederhergestellt.')+changes+(unresolvedListings().length?' Unter „Positionen“ kannst du fehlende Wertpapier-Stammdaten ansehen.':''));
 }catch(err){
  notify(restoreCommitted&&!(err instanceof RestoreReadbackError)?'Portfolio wiederhergestellt. '+followUp+' prüfen: '+err.message+'. Portfolio nicht erneut importieren.':err.message,true);
 }finally{
  closeModal($('restoreProgress'),{force:true});setLoading(restoreStatus,false);renderBackupStatus();
  if(restoreCommitted&&!loadFailure)$('importBackup')?.focus?.({preventScroll:true});
 }
});
  // Drive only receives an encrypted package. API/RPC credentials are added to
  // that package exclusively when the user has enabled full backups.
  if(window.FolioDriveBackup){
    // Only the exact preview returned after authentication can initiate a
    // linked restore. The storage layer reopens the original encrypted bytes.
    const driveSources=new WeakMap();
    const driveBackend={
      async backupGuard(){
        const choice=backupChoiceRevision,settings=includeBackupConfiguration(),history=$('fullBackupIncludeHistory').checked;
        const verifyChoice=()=>{
          if(choice!==backupChoiceRevision||settings!==includeBackupConfiguration()||history!==$('fullBackupIncludeHistory').checked||
             settings!==(localStorage.getItem(FULL_BACKUP_OPTION)==='true')||history!==(localStorage.getItem(HISTORY_BACKUP_OPTION)==='true'))
            throw changedBackupChoice();
        };
        const current=async()=>{
          verifyChoice();
          if(isNewerPortfolioVersion())throw loadFailure;
          if(loadFailure)throw Error('Lokaler Speicher nicht lesbar. Zuerst Originaldaten sichern.');
          if(busy||saving||otherTabChangedPortfolio)throw Error('Lokaler Vorgang oder Datenkonflikt: zuerst abschließen beziehungsweise neu laden.');
          try{await portfolioStore.assertCurrent();}catch(error){
            if(/anderen Tab|Speichermodus/.test(String(error?.message)))otherTabChangedPortfolio=true;
            else lastStorageError=String(error?.message||error);
            syncPortfolioState();throw error;
          }
          verifyChoice();
          if(busy||saving||otherTabChangedPortfolio)throw Error('Lokaler Vorgang oder Datenkonflikt: zuerst abschließen beziehungsweise neu laden.');
        };
        await current();const expected=JSON.stringify(model),revision=portfolioStore.revision;
        return async()=>{await current();if(portfolioStore.revision!==revision||JSON.stringify(model)!==expected)throw Error('Lokaler Datenstand seit Sicherungsbeginn geändert. Bitte erneut sichern.');};
      },
      encryptPortfolio:()=>encryptedPortfolio({drive:true}),
      async unpackCompleteBackup(payload,text,password){
        if(payload?.kind!==COMPLETE_BACKUP_KIND||payload.backupVersion!==2)return unpackCompleteBackup(payload);
        const checked=await openLinkedPortfolioBackup(text,password);
        driveSources.set(checked.portfolio,{text,password,count:checked.linkCount,expectedRevision:portfolioStore.revision});
        return {data:checked.portfolio,configuration:checked.configuration};
      },
      linkedSource:data=>driveSources.get(data),
      validateData(data,report){
        const imported=safeImport(data,{migrate:true,report});
        validateBackupImportUndo(data.importUndo);
        if(driveSources.has(data)){
          driveSources.set(imported,driveSources.get(data));
          driveSources.delete(data);
        }
        return data.importUndo===undefined?imported:{...imported,importUndo:data.importUndo};
      },
      hasPasswordVault:hasBackupPassword,
      decryptPasswordBackup,
      assertDriveBackupTextSize,
      async adoptPasswordVault(envelope,password){
        await adoptBackupPassword(envelope,password);
        await refreshBackupPasswordStatus();
        await window.FolioDriveBackup?.refreshVaultStatus?.();
      },
      async restoreData(data,configuration=null){
        if(saving||otherTabChangedPortfolio)throw Error('Speicherung aktiv oder Daten durch anderen Tab verändert. Bitte zuerst neu laden.');
        const targetRevision=portfolioStore.revision;
        const imported=safeImport(data,{migrate:true});
        const linked=this?.linkedSource?.(data);
        if(linked){
          if(loadFailure||!portfolioStore.isIndexedDB||targetRevision!==linked.expectedRevision)
            throw Error('Für Wallet-Verbindungen ist ein intakter, aktueller IndexedDB-Speicher erforderlich.');
          if(!confirm(linkedRestoreHint(linked.count)+' Ohne Wallet-Abfrage übernehmen?'))
            throw Error('Wiederherstellung abgebrochen.');
        }
        // Drive already confirmed replacement. Explain the permanent format change
        // here too, before offering the local rollback copy or touching storage.
        const protectedRestore=Boolean(model.etfPlans||imported.etfPlans);
        if(protectedRestore&&!confirm('Drive-Backup wiederherstellen?'+etfRestoreHint(model,imported)))
          throw Error('Wiederherstellung abgebrochen.');
        let restoreCommitted=false;
        try{
        if(loadFailure){
          if(!portfolioStore.isIndexedDB||!recoveryDownloaded)throw Error('Beschädigte Originaldaten zuerst unter „Daten retten“ exportieren, danach Wiederherstellung erneut starten.');
          const accepted=decideImportedConfiguration(configuration);
          imported.settings={...(accepted?.settings??defaultSettings()),allocationPlan:imported.settings.allocationPlan};
          await portfolioStore.recoverFromBackup(imported,recoveryOriginal,data.importUndo,{confirmedRestore:protectedRestore});
          restoreCommitted=true;
          if(accepted)applyImportedConfiguration(accepted);
          location.reload();return;
        }
        if(model.holdingObservations&&!retainsObservations(model,imported)&&!confirm('Dieses Backup ersetzt auch bestätigte Bestandsnachweise. Trotzdem wiederherstellen?'))
          throw Error('Wiederherstellung abgebrochen.');
        // Before overwriting meaningful local data, offer a rollback backup.
        // On a fresh device with no holdings yet, no rollback is required.
        const rollback=Boolean(model.providers.length||model.positions.length||model.snapshots.length||model.bookings?.length||model.walletHistory||model.etfPlans?.size);
        if(rollback){
          if(await hasBackupPassword()){
            if(!confirm('Verschlüsselte Rückfallsicherung vor dem Ersetzen herunterladen?'))
              throw Error('Wiederherstellung abgebrochen.');
            await exportEncryptedFile({rollback:true});
          }else{
            if(!confirm('Auf diesem Gerät ist noch kein Backup-Passwort eingerichtet. Die unverschlüsselte Rückfallsicherung enthält Bestände, Buchungen und ggf. Historien, aber keine Wallet-Verbindungen oder Zugangsdaten. Fortfahren?'))
              throw Error('Wiederherstellung abgebrochen, bis eine lokale Rückfallsicherung möglich ist.');
            await downloadBackup({rollback:true});
          }
          if(!confirm('Ist die Rückfallsicherung sicher gespeichert? Erst dann das lokale Portfolio ersetzen.'))
            throw Error('Wiederherstellung abgebrochen.');
        }
        const accepted=decideImportedConfiguration(configuration);
        imported.settings={...(accepted?.settings??model.settings),allocationPlan:imported.settings.allocationPlan};
        if(portfolioStore.revision!==targetRevision)throw Error('Portfolio wurde inzwischen geändert. Bitte Wiederherstellung erneut starten.');
        const previous=model;
        if(!linked){model=imported;filter='all';}
        try{await save(linked?imported:undefined,{csvImport:null,importUndo:data.importUndo,confirmedRestore:true,plainRestore:!linked,
          linkedRestore:linked?{text:linked.text,password:linked.password,expectedRevision:targetRevision,restoreSettings:Boolean(accepted)}:null})}catch(error){
          if(model===imported)model=previous;
          throw error;
        }
        restoreCommitted=true;
        if(accepted)applyImportedConfiguration(accepted);
        // Only a confirmed rollback followed by a committed replacement counts.
        backupDone({created:rollback});
        if(accepted)syncApiSettingsForm();
        notify('Portfoliodaten aus Google Drive übernommen.');
        return true;
        }catch(error){
          if(restoreCommitted){
            // Only attach this boundary after the existing storage operation resolved.
            const committedError=new Error(String(error?.message||error),{cause:error});
            committedError.restoreCommitted=true;
            throw committedError;
          }
          throw error;
        }
      },
      onBackedUp(){backupDone({created:false});}
    };
    void window.FolioDriveBackup.init(driveBackend).catch(error=>notify('Google-Drive-Modul: '+String(error?.message||error),true));
  }
  $('deleteAll').addEventListener('click',async ()=>{
 if(!confirm('Alle lokalen Positionen, Bewertungen, API-Schlüssel und ältere Migrationskopien auf diesem Gerät endgültig löschen? Stelle vorher ein Backup sicher.'))return;
 try{
  await portfolioStore.removeAll();
  // A protected empty record still owns its format, including the next CSV undo.
  model=portfolioStore.isIndexedDB?await portfolioStore.reload():blankModel();
  loadFailure=null;filter='all';render();syncApiSettingsForm();
  try{await clearAlphaCache();}catch{notify('Portfolio und Zugangsdaten gelöscht. Der Kurscache konnte nicht entfernt werden; bitte die Website-Daten im Browser prüfen.',true);return;}
  notify('Lokale FolioLab-Daten einschließlich alter Migrationskopien gelöscht.');
 }catch(error){notify('Lokale Daten konnten nicht vollständig gelöscht werden. Bitte die Website-Daten im Browser prüfen.',true);}
});
  const apiCredentialFields=['alphaVantageKey','marketstackKey','coinGeckoKey','etherscanKey','binplorerKey','eodhdWorkerAccessToken'];
$('clearApiKeys').addEventListener('click',async ()=>{
 if(!confirm('Alle gespeicherten API-Schlüssel und den privaten Solana-RPC-Zugang auf diesem Gerät entfernen? Portfolio und Konten bleiben erhalten.'))return;
 try{
  for(const key of apiCredentialFields)model.settings[key]='';
  model.settings.solanaRpc=defaultSettings().solanaRpc;
  await save();
  purgeLegacySnapshots(localStorage);
  if(portfolioStore.isIndexedDB)localStorage.removeItem('foliolab-open-v1');
  for(const key of apiCredentialFields)if($('apiSettings').elements[key])$('apiSettings').elements[key].value='';
  $('solanaRpc').value=model.settings.solanaRpc;
  notify('API-Schlüssel und privater RPC-Zugang entfernt. Portfolio bleibt erhalten.');
 }catch(error){
  notify('Zugangsdaten konnten nicht vollständig entfernt werden. Bitte den lokalen Speicher prüfen.',true);
 }
});
const marketReportOpener=$('previewMarketDiagnostic');
const marketReportDialog=$('marketDiagnosticDialog');
const marketReportPreview=$('marketDiagnosticPreview');
let lastMarketCheck=marketDiagnosticReport();
configureModal(marketReportDialog,{onClose:()=>{marketReportPreview.textContent='';}});
marketReportOpener.addEventListener('click',()=>{
 if(!canOpenModal(marketReportDialog))return;
 const {browserConnection}=marketDiagnosticReport(navigator.onLine);
 marketReportPreview.textContent=JSON.stringify({...lastMarketCheck,browserConnection},null,2)+'\n';
 openModal(marketReportDialog,marketReportOpener);
});
$('downloadMarketDiagnostic').addEventListener('click',()=>{
 if(!marketReportDialog.open||!marketReportPreview.textContent)return;
 const file=new Blob([marketReportPreview.textContent],{type:'application/json'});
 const url=URL.createObjectURL(file),link=document.createElement('a');
 link.href=url;link.download='foliolab-kursdiagnose.json';
 document.body.append(link);
 try{link.click();}finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 closeModal(marketReportDialog);
});
$('checkMarketSources').addEventListener('click',async()=>{
 const button=$('checkMarketSources'),status=$('marketDiagnosticStatus');
 if(button.disabled)return;
 button.disabled=true;
 marketReportOpener.disabled=true;
 status.textContent='Prüfe gespeicherte Kursquellen für höchstens vier vorhandene Notierungen …';
 try{
  const result=await diagnoseMarketSources(model.settings,model.positions);
  lastMarketCheck=marketDiagnosticReport(undefined,result.rows);
  status.replaceChildren();
  const headline=document.createElement('p');headline.textContent=result.message;status.append(headline);
  for(const item of result.rows){
   const row=document.createElement('p');row.className='diagnostic-row';
   const strong=document.createElement('strong');strong.textContent=item.symbol+' · '+(item.provider?item.provider+' · ':'')+item.label;
   const hint=document.createElement('span');hint.textContent=' '+item.help;
   row.append(strong,hint);status.append(row);
  }
 }catch{
  lastMarketCheck=marketDiagnosticReport(undefined,[{status:'error',code:'other'}]);
  status.textContent='Diagnose nicht möglich. Keine Portfoliodaten verändert.';
 }finally{button.disabled=false;marketReportOpener.disabled=false;}
});
// Migration always includes wallet history. Credentials follow the existing,
// explicit encrypted-full-backup opt-in; never put them in a plain export.
async function downloadMigrationBackup(draft){
 const withConfiguration=includeBackupConfiguration();
 const data=withConfiguration?(await readBackupData(true,draft)).data:projectLocal(draft,'migration');
 const payload=withConfiguration
  ?await encryptWithBackupPassword(JSON.stringify(fullBackupPayload(data,backupConfiguration(draft.settings))))
  :JSON.stringify(data,null,2);
 await portfolioStore.assertCurrent();
 offerFile(localJSONBackupFile(payload),`foliolab-migration-${withConfiguration?'verschluesselt-':''}${new Date().toISOString().slice(0,10)}.json`);
}
$('migrateToIDB').addEventListener('click',async()=>{
 const button=$('migrateToIDB');
 if(button.disabled||saving||loadFailure)return;
 if(!confirm('Andere FolioLab-Tabs schließen. Zuerst wird eine Sicherung aller Portfoliodaten einschließlich Wallet-Historie heruntergeladen. Einstellungen und API-Schlüssel sind nur enthalten, wenn du ihre Mitnahme im verschlüsselten Vollbackup aktiviert hast. Fortfahren?'))return;
 button.disabled=true;saving=true;
 try{
  await portfolioStore.assertCurrent();
  const draft=structuredClone(model);
  await downloadMigrationBackup(draft); // failure/cancellation must never cut over
  if(!confirm('Ist die Migrationssicherung sicher gespeichert? Der Browser kann den gespeicherten Download nicht selbst bestätigen. Zugangsdaten bleiben lokal und unverschlüsselt in IndexedDB. Die bisherige Kopie bleibt eingefrorenes Rückfallmaterial. Jetzt ausdrücklich umstellen?'))return;
  await portfolioStore.assertCurrent();
  await portfolioStore.migrate(draft);location.reload();
 }catch(error){notify('Speicherumstellung abgebrochen: '+String(error.message||error).slice(0,170),true);}
 finally{saving=false;button.disabled=false;}
});
$('runLegacyQuoteAudit').addEventListener('click',()=>{
 legacyAuditPerformed=true;renderLegacyQuoteAudit();
});
$('legacyQuoteAuditResults').addEventListener('click',event=>{
 const button=event.target.closest('button[data-audit-fix]');
 if(button&&!button.disabled)void confirmLegacyQuoteRepair(button.dataset.id,button.dataset.auditFix,button);
});
$('apiSettings').addEventListener('submit',async e=>{
 e.preventDefault();
 const f=new FormData(e.currentTarget);
 try{
  const publicInstrumentEndpoint=validatedPublicEndpoint(String(f.get('publicInstrumentEndpoint')||'').trim())||'';
  const eodhdWorkerEndpoint=validatedPublicEndpoint(String(f.get('eodhdWorkerEndpoint')||'').trim())||'';
  const eodhdWorkerAccessToken=String(f.get('eodhdWorkerAccessToken')||'').trim();
  if(Boolean(eodhdWorkerEndpoint)!==Boolean(eodhdWorkerAccessToken))
   throw Error('Für den EODHD-Worker bitte Adresse und Zugriffsschlüssel gemeinsam eintragen oder beide leer lassen.');
  if(eodhdWorkerAccessToken&&!/^[A-Za-z0-9_-]{24,128}$/.test(eodhdWorkerAccessToken))
   throw Error('Der Worker-Zugriffsschlüssel muss 24 bis 128 Zeichen aus Buchstaben, Zahlen, _ oder - enthalten.');
  const changes={publicInstrumentEndpoint,eodhdWorkerEndpoint,eodhdWorkerAccessToken,
   securitySource:String(f.get('securitySource')||'auto')};
  for(const key of ['alphaVantageKey','marketstackKey','coinGeckoKey','etherscanKey','binplorerKey'])
   if(f.has(key))changes[key]=String(f.get(key)||'').trim();
  Object.assign(model.settings,changes);
  await save();renderMarketSupply();notify('Datenquellen und Zugänge lokal gespeichert.');
 }catch(error){notify(error.message,true);}
});$('solanaRpc').addEventListener('change',async e=>{try{const url=new URL(e.target.value);if(url.protocol!=='https:'||url.username||url.password)throw Error('Der Solana-RPC muss eine HTTPS-Adresse ohne Zugangsdaten im Benutzernamen verwenden.');model.settings.solanaRpc=url.toString();await save();$('solanaRpcTestStatus').textContent='RPC-Adresse gespeichert. Mit „Verbindung & Staking prüfen“ kannst du den Zugang testen.';notify('Solana-RPC aktualisiert.');}catch(error){e.target.value=model.settings.solanaRpc;notify(error.message,true);}});
  $('testSolanaRpc').addEventListener('click',async()=>{
   const button=$('testSolanaRpc'),status=$('solanaRpcTestStatus'),rpc=$('solanaRpc').value.trim();
   button.disabled=true;
   status.textContent='Verbindung und native Staking-Abfrage werden geprüft …';
   try{
    if(!rpc)throw Error('Bitte zuerst die vollständige HTTPS-RPC-Adresse einfügen.');
    const knownAddress='11111111111111111111111111111111';
    // Test only public Blockchain metadata; no signing, no wallet or API secret logging.
    await solanaRpcRead(rpc,'getBalance',[knownAddress,{commitment:'confirmed'}]);
    try{
     await solanaRpcRead(rpc,'getProgramAccounts',[
      'Stake11111111111111111111111111111111111111',
      {encoding:'jsonParsed',commitment:'confirmed',filters:[{dataSize:200},{memcmp:{offset:44,bytes:knownAddress}}]}
     ]);
     status.textContent='Verbindung erfolgreich. Der RPC unterstützt native Solana-Staking-Abfragen. Du kannst deine Wallet jetzt erneut scannen.';
    }catch(error){
     status.textContent='RPC erreichbar, aber die native Staking-Abfrage ist blockiert. Prüfe den Anbieterzugang (z. B. Helius) oder dessen Limits. Details: '+String(error.message||error).slice(0,180);
    }
   }catch(error){
    status.textContent='Solana-RPC nicht erreichbar: '+String(error.message||error).slice(0,180);
   }finally{button.disabled=false;}
  });
  renderRefreshFrequency();$('autoRefresh').addEventListener('change',async e=>{try{model.settings=refreshSettings({...model.settings,autoRefresh:e.target.value});await save();notify(e.target.value==='off'?'Automatische Aktualisierung deaktiviert.':'Aktualisierungsintervall gespeichert.');}catch{renderRefreshFrequency();}});
  syncApiSettingsForm();
  installPrompt=window.folioInstallPrompt??null;delete window.folioInstallPrompt;
  window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;updateInstallControls();});
  window.addEventListener('appinstalled',()=>{installPrompt=null;document.documentElement.dataset.appInstalled='1';updateInstallControls();notify('FolioLab wurde als App installiert.');});
  document.querySelectorAll('[data-install-action]').forEach(button=>button.addEventListener('click',async()=>{
   if(installPromptBusy)return;
   const prompt=isAppInstalled()?null:installPrompt;
   if(!prompt){
    if(button.id==='installButtonMobile'&&!button.hidden){
     const platforms=$('installHelpPlatforms');
     const ua=navigator.userAgent;
     const platform=/Android/i.test(ua)?'android':/iPhone|iPad|iPod/i.test(ua)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)?'ios':'desktop';
     for(const name of [platform,...['android','ios','desktop'].filter(name=>name!==platform)]){
      platforms.append(platforms.querySelector('[data-install-platform='+name+']'));
     }
     openModal($('installHelpDialog'),button);
    }
    return;
   }
   installPromptBusy=true;installPrompt=null;updateInstallControls();
   try{await prompt.prompt();const choice=await prompt.userChoice;if(choice?.outcome==='dismissed')notify('Installation abgebrochen.');
    if(choice?.outcome==='accepted'){++installCheckSequence;relatedInstallState='unknown';}}catch{notify('Installation konnte nicht gestartet werden.',true);}
   finally{installPromptBusy=false;updateInstallControls();restoreInstallFocus(button);}
  }));
  // Firefox can leave a programmatically focused hint below a short sidebar.
  // Scroll only this existing sidebar, never the portfolio page or its data.
  const revealInstallHintFocus=()=>{
   const sidebar=$('sidebarInstallHint').closest('.sidebar'),target=document.activeElement;
   if(!sidebar||!$('sidebarInstallHint').contains(target)||!target?.getClientRects().length)return;
   const box=sidebar.getBoundingClientRect(),r=target.getBoundingClientRect();
   const top=Math.max(0,box.top)+6,bottom=Math.min(innerHeight,box.bottom)-6;
   if(r.bottom>bottom)sidebar.scrollTop+=r.bottom-bottom;
   else if(r.top<top)sidebar.scrollTop-=top-r.top;
  };
  // Native focus scrolling does not consistently account for the mobile sticky bars.
  const revealMobileControlFocus=()=>{
   const target=document.activeElement;
   if(!target?.getClientRects().length||target!==$('positionValueFilter')&&!target.closest('#morePage.active'))return;
   if(!phoneLayout.matches)return;
   const top=Math.max(0,$('sectionNav').getBoundingClientRect().bottom)+6;
   const bottom=$('mobileNav').getBoundingClientRect().top-6;
   const r=target.getBoundingClientRect(),delta=r.top<top?r.top-top:r.bottom>bottom?r.bottom-bottom:0;
   if(delta)window.scrollBy({top:delta,left:0,behavior:'auto'});
  };
  // Enlarged labels can wrap in both mobile bars. Keep focused content clear of their actual heights.
  const mobileBarObserver=new ResizeObserver(entries=>{
   for(const {target} of entries){
    const property=target.id==='mobileNav'?'--mobile-nav-height':'--section-nav-height';
    document.documentElement.style.setProperty(property,target.getBoundingClientRect().height+'px');
   }
  });
  mobileBarObserver.observe($('mobileNav'));
  mobileBarObserver.observe($('sectionNav'));
  $('positionValueFilter').addEventListener('focusin',revealMobileControlFocus);
  $('morePage').addEventListener('focusin',()=>requestAnimationFrame(revealMobileControlFocus));
  window.addEventListener('resize',revealMobileControlFocus);
  // Font enlargement can resize an already focused field without another focus event.
  new ResizeObserver(revealMobileControlFocus).observe($('positionValueFilter'));
  $('sidebarInstallHint').addEventListener('focusin',revealInstallHintFocus);
  window.addEventListener('resize',revealInstallHintFocus);
  $('dismissInstallHint').addEventListener('click',()=>{
   installHintPreference.dismiss();updateInstallControls();restoreInstallFocus(null);
  });
}
const securityCatalog=bindSecurityCatalog($('securityCatalog'),{notify});
// Keep the ordinary editor available even without the optional modules
// (including a previously cached offline app).
function mountPreview(options){
 let receipt;
 options.root.textContent='Bilderkennung nicht freigeschaltet.';
 Promise.all([import('./screenshot-preview/adapter.js'),import('./screenshot-preview/service.js')])
  .then(([adapter,service])=>{
   if(!options.signal.aborted)receipt=adapter.mountPreview(options,service.default);
  }).catch(()=>{options.root.textContent='Bilderkennung nicht verfügbar.';});
 return ()=>receipt?.();
}
const manualHoldings=bindHoldingsSetup($('setupDialog'),{
 getModel:()=>model,getRevision:()=>portfolioStore.revision,
 host:holdingsHost,onLocal:()=>$('backupFile').click(),onDrive:openDriveSettings,
 async commit(draft,baseline,revision){
  await portfolioStore.assertCurrent();
  if(busy||saving||loadFailure||revision!==portfolioStore.revision||baseline!==JSON.stringify(model))
   throw Error('Datenstand geändert oder gerade in Bearbeitung. Bitte die Einrichtung erneut öffnen.');
  // Reuse the existing zero-booking evidence undo, including the pristine before-image.
  if(draft.holdingObservations?.length>(model.holdingObservations?.length||0)&&!portfolioStore.isIndexedDB)
   throw Error('Für die gemeinsame Rücknahme bitte zuerst unter „Mehr“ den transaktionalen Speicher aktivieren.');
  return saveBookingOperation(draft,'import',0,'Bestand gespeichert',undefined,{confirmedSetup:!model.positions.length});
 },
 finish(sources,undo){
  go(sources?'more':'dashboard',{section:sources?'#moreSources':''});
  const target=sources?$('sectionNav').querySelector('[data-section="moreSources"]'):$('totalValue');
  target.focus({preventScroll:true});
  target.scrollIntoView({block:'center',behavior:'instant'});
  if(!undo)notify('Bestand gespeichert. '+(sources?'Quellen kannst du einzeln ergänzen.':'Dein Depot ist eingerichtet.'));
 }
},mountPreview);
const assetWizard=createAssetWizard($('wizardDialog'),{
 getModel:()=>model,
 onWalletImport:openWalletImport,
 onExistingPosition:positionId=>openBooking({positionId}),
 onCatalog:()=>go('more',{section:'#catalogEntry',focusTitle:true}),
 onCommit:async ({draft})=>{
  if(busy)throw Error('Kurs- oder Wallet-Abruf läuft. Bitte nach dem Abschluss erneut speichern.');
  await save(draft,{resetFilter:false});
 },
 lookupPublic:async(term)=>queryPublicInstruments(model.settings.publicInstrumentEndpoint,term),
 lookupListings:async(term)=>(await discoverSecurityListings(term,model.settings)).results
});
{const origin=$('driveOriginExample');if(origin&&/^https?:/.test(location.origin))origin.textContent=location.origin;}
$('benchmarkPeriods').innerHTML=renderChartPeriodButtons('wealth','data-benchmark-range',range);
$('chartPeriods').innerHTML=groupExtraWealthPeriods(renderChartPeriodButtons('wealth','data-range',range));
const historyOptionsDialog=(()=>{
 const options=$('chartPeriods').querySelector('.period-more');
 options.classList.add('history-period-options');
 const panel=document.createElement('dialog');
 panel.className='app-dialog dialog-compact history-options-popover';
 panel.id='historyOptionsPanel';
 panel.setAttribute('role','dialog');
 panel.setAttribute('aria-modal','true');
 panel.setAttribute('aria-labelledby','historyOptionsTitle');
 panel.innerHTML='<div class="dialog-head"><h2 id="historyOptionsTitle" tabindex="-1">Verlauf einstellen</h2><button type="button" class="icon-close" data-dialog-close aria-label="Schließen">×</button></div>'+
  '<div class="dialog-body"></div><div class="dialog-footer"><button type="button" class="btn light" data-dialog-close>Schließen</button></div>';
 panel.querySelector('.dialog-body').append(options.querySelector('.period-more-list'),$('historyOptions').content.cloneNode(true));
 options.after(panel);
 return bindDialogDisclosure(options,panel);
})();
const historyCalendarDialog=bindDialogDisclosure($('historyCalendarDisclosure'),$('historyCalendarPanel'),{
 prepare:()=>{
  $('chartPeriods').querySelector('[data-open-history-calendar]')?.setAttribute('aria-expanded','true');
  renderHistoryCalendar();
 },
 onClose:()=>$('chartPeriods').querySelector('[data-open-history-calendar]')?.setAttribute('aria-expanded','false')
});
layoutPeriodMore();bindPeriodMore();
for(const type of ['click','input','change','submit'])document.addEventListener(type,event=>{
 if(!loadFailure)return;
 const control=event.target.closest('button,input,select,textarea,form');
 if(!control||recoveryControlAllowed(control))return;
 event.preventDefault();event.stopImmediatePropagation();
},true);
// Preserve the full monetary value when large accessibility text exceeds its column.
function installDashboardAmountSizing(){
 const amount=$('totalValue');
 function syncText(){
  amount.style.setProperty('--amount-length',String(Math.max(1,amount.textContent.length)));
 }
 new MutationObserver(syncText).observe(amount,{childList:true,characterData:true,subtree:true});
 syncText();
}
function openDriveSettings(){
 go('more',{section:'#googleDriveBackupSetup'});
 $('pageTitle').tabIndex=-1;
 $('pageTitle').focus({preventScroll:true});
}
function reflectTopScroll(){
 const root=document.documentElement,scrolled=window.scrollY>8;
 if(root.hasAttribute('data-scrolled')!==scrolled)root.toggleAttribute('data-scrolled',scrolled);
}
window.addEventListener('scroll',reflectTopScroll,{passive:true});
window.addEventListener('pageshow',reflectTopScroll);
reflectTopScroll();
installDashboardAmountSizing();
initNav();initEvents();installCredentialVisibility();
headerStatus=installHeaderStatus({
 checkStorageCurrent:async()=>{if(loadFailure||saving)return;try{await portfolioStore.assertCurrent();}catch(error){if(isNewerPortfolioVersion(error))loadFailure=error;else if(/anderen Tab|Speichermodus/.test(String(error?.message)))otherTabChangedPortfolio=true;else lastStorageError=String(error?.message||error);syncPortfolioState();}},
 onStorageStatus:state=>renderBackupStatus(state,{summaryOnly:location.hash!=='#moreData'}),
 readStorage:()=>({saving,conflict:otherTabChangedPortfolio,error:isNewerPortfolioVersion()?loadFailure.message:loadFailure instanceof RestoreReadbackError?restoreReadbackHint:loadFailure?'Gespeicherter Datenstand nicht lesbar. Originaldaten zuerst sichern.':lastStorageError,displayError:lastDisplayError,indexedDB:portfolioStore.isIndexedDB}),
 onStorageHelp:()=>{if(!loadFailure){go('more',{section:'#moreData'});$('exportBackup').focus();return;}const target=$('notice');target.tabIndex=-1;target.scrollIntoView({block:'center'});target.focus();},
 onDataSettings:()=>go('more',{section:'#moreData',focusTitle:true}),
 onDriveSettings:openDriveSettings
});
$('portfolioStorageState').textContent=loadFailure?'Speicher nicht verfügbar. Keine Änderungen gespeichert.':portfolioStore.isIndexedDB?'Transaktionale IndexedDB aktiv':'Bisheriger Browser-Speicher aktiv';
$('migrateToIDB').classList.toggle('hidden',portfolioStore.isIndexedDB);
// Existing pre-cutover installations alone get a one-time, consented handover.
// Technical rollback/recovery remains in PortfolioStorage, never a regular UI choice.
$('storageMigrationSetup').classList.toggle('hidden',portfolioStore.isIndexedDB||Boolean(loadFailure));
// Keep a user's draft visible, but block stale writes until an explicit reload.
// localStorage compare-before-set alone is not an atomic multi-tab lock.
window.addEventListener('storage',event=>{
 if(event.storageArea===localStorage&&[FULL_BACKUP_OPTION,HISTORY_BACKUP_OPTION,null].includes(event.key))backupChoiceRevision++;
 if(event.storageArea===localStorage&&[MATURITY_REMINDER_KEY,HOLDINGS_REMINDER_KEY,HOLDINGS_SKIP_KEY,CHECK_DATES_KEY,null].includes(event.key)){
  syncMaturityDates($('moreDates').open);
  return;
 }
 if(event.storageArea===localStorage&&event.key===SAVED_BOOKING_FILTER_KEY){
  renderSavedBookingFilter(!hasJournalBookings());
  return;
 }
 if(event.storageArea!==localStorage||!['foliolab-open-v1',MODE_KEY].includes(event.key)||event.oldValue===event.newValue||loadFailure)return;
 otherTabChangedPortfolio=true;syncPortfolioState();
 editor?.invalidateNativeSimulation?.();
 for(const value of document.querySelectorAll('#csvReview .flatex-amount-review'))value.replaceWith(Object.assign(document.createElement('p'),{className:'small-help flatex-amount-status',textContent:'Betragsprüfung: Datenstand geändert – neu laden.'}));
 const cashResult=$('cashComparisonResult');
 if(cashResult)cashResult.textContent='Der Datenstand wurde geändert. Bitte diesen Tab neu laden und erneut prüfen.';
 const interestResult=$('interestResult');if(interestResult)interestResult.textContent='Der Datenstand wurde geändert. Bitte diesen Tab neu laden und erneut prüfen.';
 const notice=$('notice');
 notice.textContent='Portfolio in einem anderen Tab geändert. Bitte diesen Tab neu laden, bevor du weitere Änderungen speicherst. Ungespeicherte Eingaben vorher sichern.';
 notice.setAttribute('role','alert');
 notice.classList.remove('hidden');
});
let rescueSession;
function startRescue(source){
 const dialog=$('rescueDialog');
 if(dialog.open||!canOpenModal(dialog))return;
 rescueSession={source,controller:new AbortController()};
 $('rescueForm').reset();
 $('rescueStatus').textContent='';
 $('rescueSubmit').disabled=false;
 $('rescueFields').hidden=$('rescueSubmit').hidden=false;
 $('rescueSaved').hidden=true;
 openModal(dialog);
}
function bindOriginalRescue(){
 const dialog=$('rescueDialog'),form=$('rescueForm'),status=$('rescueStatus');
 installCredentialVisibility(form,{maskOnReset:true});
 configureModal(dialog,{
  initialFocus:()=>$('rescuePassword'),
  beforeClose(){rescueSession?.controller.abort();form.reset();},
  onClose(){
   rescueSession?.controller.abort();
   rescueSession=null;form.reset();
  }
 });
 $('exportHistoryOriginal').addEventListener('click',()=>startRescue('history'));
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  const session=rescueSession,button=$('rescueSubmit');
  if(!session||!dialog.open||button.disabled||button.hidden)return;
  const {source,controller:{signal}}=session;
  const password=$('rescuePassword').value,confirmation=$('rescueConfirm').value;
  if(password!==confirmation){
   status.textContent='Die Rettungspasswörter stimmen nicht überein.';
   $('rescueConfirm').select();return;
  }
  button.disabled=true;form.reset();
  status.textContent='Originaldaten werden verschlüsselt und geprüft …';
  const active=()=>session===rescueSession&&dialog.open&&!signal.aborted;
  try{
   const original=source==='history'?await portfolioStore.historyOriginal():
    source==='damaged-idb'?await portfolioStore.unverifiedBackup():localStorage.getItem('foliolab-open-v1');
   if(!active())return;
   const file=await createOriginalRescue({source,original,password,confirmation,signal});
   if(!active())return;
   offerFile(file,'foliolab-rettungsarchiv-'+source+'.json');
   if(source==='history'){
    closeModal(dialog);notify('Geprüftes Rettungsarchiv zum Download angeboten.');return;
   }
   session.original=original;
   $('rescueFields').hidden=button.hidden=true;
   status.textContent='Prüfe, ob das Rettungsarchiv sicher gespeichert ist. Erst danach kannst du ein Portfolio-Backup auswählen.';
   $('rescueSaved').hidden=false;$('rescueSaved').focus();
  }catch{
   if(!active())return;
   status.textContent='Keine Datei erstellt. Daten fehlen, sind geschützt, zu groß oder nicht sicher darstellbar. Original bleibt unverändert.';
   button.disabled=false;$('rescuePassword').focus();
  }
 });
 $('rescueSaved').addEventListener('click',()=>{
  if(!dialog.open||$('rescueSaved').hidden||!Object.hasOwn(rescueSession,'original'))return;
  recoveryOriginal=rescueSession.original;recoveryDownloaded=true;
  $('recoverBackup').disabled=false;
  closeModal(dialog,{restoreFocus:false});$('recoverBackup').focus();
 });
}
function showRecoveryNotice(){
 if($('downloadRaw')||$('reloadPortfolio'))return;
 const notice=$('notice');notice.setAttribute('role','alert');notice.classList.remove('hidden');
 if(isNewerPortfolioVersion()){
  notice.textContent=loadFailure.message+' Änderungen sind gesperrt. Ungespeicherte Eingaben vor dem Neuladen sichern. ';
  const reload=document.createElement('button');
  reload.id='reloadPortfolio';reload.className='btn outline';reload.type='button';reload.textContent='Neu laden';
  reload.addEventListener('click',reloadForUpdate);
  notice.append(reload);
  return;
 }
 const readbackFailed=loadFailure instanceof RestoreReadbackError;
 const help=readbackFailed?'<strong>'+restoreReadbackHint+'</strong> <button class="btn outline" type="button" id="reloadPortfolio">Neu laden</button> ':
  '<strong>Gespeicherter Datenstand nicht lesbar.</strong> Änderungen sind gesperrt. Zuerst Originaldaten sichern, dann ein geprüftes Backup wiederherstellen. ';
 notice.innerHTML=help+
  (portfolioStore.isIndexedDB?'<strong>Hinweis: Die IDB-Originaldatei kann lokale API-Schlüssel enthalten!</strong> ':'')+
  '<button class="btn outline" type="button" id="downloadRaw">Originaldaten sichern</button> '+
  '<button class="btn outline" type="button" id="recoverBackup" disabled>Backup auswählen</button>';
 $('reloadPortfolio')?.addEventListener('click',()=>location.reload());
 $('downloadRaw').addEventListener('click',()=>{
  recoveryDownloaded=false;recoveryOriginal=null;
  $('recoverBackup').disabled=true;
  startRescue(portfolioStore.isIndexedDB?'damaged-idb':'damaged-local');
 });
 $('recoverBackup').addEventListener('click',()=>{
  if(!recoveryDownloaded)return notify('Zuerst die Originaldaten als Datei sichern.',true);
  $('backupFile').click();
 });
}
function apiSettingsHasDraft(){
 const form=$('apiSettings');
 if(!form)return false;
 for(const key of ['securitySource','alphaVantageKey','marketstackKey','coinGeckoKey','etherscanKey','binplorerKey','publicInstrumentEndpoint','eodhdWorkerEndpoint','eodhdWorkerAccessToken']){
  const field=form.elements.namedItem(key);
  if(!field)continue;
  const current=String(field.value||'').trim(),stored=String(model.settings[key]||(key==='securitySource'?'auto':'')).trim();
  if(current===stored)continue;
  if(key==='publicInstrumentEndpoint'||key==='eodhdWorkerEndpoint'){
   try{if((validatedPublicEndpoint(current)||'')===(validatedPublicEndpoint(stored)||''))continue;}catch{}
  }
  return true;
 }
 return false;
}
function pwaUpdateShouldDefer(){
 const active=document.activeElement;
 return saving||busy||Boolean(editor)||Boolean(document.querySelector('dialog[open]'))||
  Boolean(active&&active.matches('input, textarea, select, [contenteditable="true"]'))||
  Boolean(document.querySelector('#allocationPlanEditor:not([hidden]), #allocationSimulation:not([hidden])'))||apiSettingsHasDraft();
}
function reloadForUpdate(){
 if(saving||busy||editor||document.querySelector('dialog[open]')){
  notify('Bitte den laufenden Vorgang zuerst abschließen.',true);return;
 }
 if(apiSettingsHasDraft()&&!confirm('Datenquellen-Eingaben sind noch nicht gespeichert. Eingaben verwerfen und FolioLab jetzt aktualisieren?'))return;
 location.reload();
}
function showPwaUpdateNotice(){
 let banner=$('pwaUpdateNotice');
 if(banner)return;
 banner=document.createElement('div');
 banner.id='pwaUpdateNotice';
 banner.className='pwa-update-notice';
 banner.setAttribute('role','status');
 const message=document.createElement('span');
 message.textContent='Neue FolioLab-Version verfügbar.';
 const button=document.createElement('button');
 button.type='button';
 button.textContent='Jetzt aktualisieren';
 button.addEventListener('click',reloadForUpdate);
 banner.append(message,button);
 document.body.appendChild(banner);
}
if('serviceWorker'in navigator&&(location.protocol==='https:'||['localhost','127.0.0.1'].includes(location.hostname))){
 let existingController=Boolean(navigator.serviceWorker.controller);
 navigator.serviceWorker.addEventListener('controllerchange',()=>{
  if(existingController){
   if(pwaUpdateShouldDefer())showPwaUpdateNotice();
   else location.reload();
  }
  existingController=true;
 });
 navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(registration=>{
  let lastUpdateCheck=Date.now();
  document.addEventListener('visibilitychange',()=>{
   if(document.hidden||Date.now()-lastUpdateCheck<10*60*1000)return;
   lastUpdateCheck=Date.now();
   void registration.update().catch(()=>{});
  });
 }).catch(()=>{});
}
const standaloneMedia=matchMedia('(display-mode: standalone)');
const fullscreenMedia=matchMedia('(display-mode: fullscreen)');
const installDesktopMedia=matchMedia('(min-width: 721px)');
const launchedFullscreen=()=>fullscreenMedia.matches&&!document.fullscreenElement;
function restoreInstallFocus(origin){
 const target=origin?.isConnected&&origin.getClientRects().length?origin:document.querySelector('#sidebarNav [data-page="more"]:not([hidden]),#mobileNav [data-page="more"]:not([hidden])');
 if(target?.getClientRects().length)target.focus({preventScroll:true});
 else document.querySelector('#mobileNav [data-page="more"]')?.focus({preventScroll:true});
}
async function checkMobileInstallation(){
 const sequence=++installCheckSequence;
 if(!/Android/i.test(navigator.userAgent)||typeof navigator.getInstalledRelatedApps!=='function')return;
 try{
  const related=await navigator.getInstalledRelatedApps();
  if(sequence!==installCheckSequence)return;
  // The manifest declares only this PWA as a related web app.
  relatedInstallState=related.some(app=>app.platform==='webapp')?'installed':'absent';
 }catch{
  if(sequence!==installCheckSequence)return;
  relatedInstallState='unknown';
 }
 updateInstallControls();
}
function isAppInstalled(){
 return standaloneMedia.matches||launchedFullscreen()||
  navigator.standalone===true||document.documentElement.dataset.appInstalled==='1'||relatedInstallState==='installed';
}
function updateInstallControls(){
 const installed=isAppInstalled(),direct=Boolean(installPrompt)&&!installed;
 const hint=$('sidebarInstallHint'),active=document.activeElement;
 hint.hidden=installed||!direct||installPromptBusy||!installDesktopMedia.matches||installHintPreference.dismissed;
 document.querySelectorAll('[data-install-action]').forEach(button=>{
  const manual=button.id==='installButtonMobile'&&!direct;
  button.hidden=button.id==='installButtonMobile'?!hint.hidden:!direct;button.disabled=installPromptBusy;
  if(manual)button.setAttribute('aria-haspopup','dialog');else button.removeAttribute('aria-haspopup');
  const name=button.dataset.installLocation==='sidebar'?'FolioLab als App nutzen':'FolioLab als App installieren';
  button.setAttribute('aria-label',name);button.title=name;
 });
 syncBackupHeaderAction();
 if((hint.hidden&&hint.contains(active))||(active?.matches('[data-install-action][hidden]')))restoreInstallFocus(null);
}
void checkMobileInstallation();
window.addEventListener('pageshow',checkMobileInstallation);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')void checkMobileInstallation();});
updateInstallControls();standaloneMedia.addEventListener('change',updateInstallControls);installDesktopMedia.addEventListener('change',updateInstallControls);
fullscreenMedia.addEventListener('change',updateInstallControls);
// The completed app owns unlocking; a missing watchdog asset must not trap it.
const startupOverlay=$('appStartup');
if(getComputedStyle(startupOverlay).visibility==='visible'&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
 startupOverlay.inert=true;
 startupOverlay.style.pointerEvents='none';
 const hide=()=>{startupOverlay.hidden=true;};
 startupOverlay.animate([{opacity:1},{opacity:0}],{duration:180,easing:'ease-out',fill:'forwards'}).finished.then(hide,hide);
}else startupOverlay.hidden=true;
document.querySelector('.layout').inert=false;
showRoute({focus:Boolean(sectionHash(page))});
if(page==='bookings'&&linkedDetailId('booking'))focusLinkedDetail();
performance.mark('foliolab-interactive');
window.dispatchEvent(new Event('foliolab:ready'));
if(!loadFailure&&hasCSVMarketPositions(model)&&(currentBookingUndo()?.kind==='import'||
 refreshFrequency(model.settings.autoRefresh)==='off'||location.protocol!=='https:')){
 // A conventional refresh would write a new revision over the import Undo.
 void refreshCSVView();
}else if(!loadFailure&&location.protocol==='https:'&&refreshFrequency(model.settings.autoRefresh)!=='off'){
  const candidates=model.positions.some(p=>p.wallet?.enabled||(p.kind==='crypto'&&p.coinId)||((model.settings.alphaVantageKey||model.settings.marketstackKey||(model.settings.eodhdWorkerEndpoint&&model.settings.eodhdWorkerAccessToken))&&['etf','stock','fund'].includes(p.kind)&&p.symbol));
  if(candidates){
   const startup=model,revision=portfolioStore.revision;
   setTimeout(async()=>{
    if(model!==startup||revision!==portfolioStore.revision)return;
    await refreshAll({automatic:true});
    if(!loadFailure&&!saving&&!otherTabChangedPortfolio&&hasCSVMarketPositions(model))void refreshCSVView();
   },1000);
  }else if(hasCSVMarketPositions(model))void refreshCSVView();
}


