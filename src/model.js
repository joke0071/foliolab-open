import {holdingInstrument,validateHoldingObservations} from './holding-observations.js';
import {applyRetainedCashEvidence} from './csv-holdings.js';
import {validateCSVTemplates} from './csv-template.js';
import {allocationPlanBasis,validateAllocationPlan} from './allocation-plan.js';
import {JOURNAL_HISTORY_VERSION,omitLegacyPortfolioTotals,removeLegacyPortfolioTotals,migrateOpeningBalances,skippedTotalMessage,normalizeLegacyQuoteText} from './journal-migration.js';
import {euroFormatter} from './format.js';
import {hasFlatexNetState,validateFlatexNetSettlements} from './flatex-net-settlement.js';
import {validateKrakenSolanaBridges,hasKrakenSolanaState} from './kraken-solana-bridge.js';
import {validateKrakenEthereumBridges,hasKrakenEthereumState} from './kraken-ethereum-bridge.js';
import {validateBitpandaWithdrawals,hasBitpandaWithdrawals} from './bitpanda-withdrawal-evidence.js';
import {validateKrakenBitcoinBridges} from './kraken-bitcoin-bridge.js';
import {validateKrakenWithdrawals} from './kraken-withdrawal-evidence.js';
import {validateUnifiedBitcoinEconomics,hasUnifiedBitcoinState} from './unified-bitcoin.js';
import {refreshSettings} from './refresh-frequency.js';
import {withoutRetiredSettings,retiredSettingsPresent} from './retired-providers.js';
import {normalizeInterestTerms} from './interest-scenario.js';
import {normalizeCashTerms} from './cash-terms.js';
import {validateCosmosHistoryPositions} from './cosmos-reward-evidence.js';
import {validateWalletHistory} from './wallet-history-state.js';
import {validatePurchaseEvidence} from './purchase-evidence.js';
import {sourceDigest,validateImportSource,validateCSVSourceState} from './import-identity.js';
import {registryCoin} from './asset-registry.js';
import {LINK_CONTRACT} from './link-explorer-evidence.js';
import {assetKey,rebuildAssets,listingId} from './assets.js';
import {validateEconomicPosition,valueSign} from './defi.js';
import {executeTransaction,captureOpenings,validateJournalEntry,ledgerQuantityAudit,restoreJournalCosts,validateTransferMatches,validateUnpricedUSDTransfers,validateKrakenMixedAllocations,validateKrakenFiatExchanges,validCalendarDate,UNPRICED_KRAKEN_CASH} from './transactions.js';
import {units,exact,preciseValue,quantityMath,SCALE} from './decimal.js';
import {currentPositionValues} from './position-history.js';
import {validateImportedPriceHistory,validateLocalBenchmarks} from './historical-csv.js';
import {enhanceKnownReferenceListing} from './reference-listings.js';
import {normalizeLegacyCoinId} from './coin-identity.js';
import {validateBookingArchive} from './booking-history.js';
import {validateNativeStakingAddress} from './native-staking-networks.js';
import {assertWalletHoldingAvailable,duplicateWalletHoldings,walletHoldingKey} from './wallet-identity.js';
import {automaticValuationConfirmed} from './quote-quality.js';
import {normalizePositionFX,grossPositionValueExact,signedPositionValueExact,positionValuation} from './fx-state.js';
export const STORE_KEY='foliolab-open-v1';
/** Remove only app-owned keys; other apps sharing this origin remain untouched. */
export function purgeLocalAppData(storage=globalThis.localStorage,{preserveStorageMode=false}={}){
 const keys=[];
 for(let i=0;i<storage.length;i++){
  const key=storage.key(i);
  if(typeof key==='string'&&key.startsWith('foliolab-open-')&&!(preserveStorageMode&&key==='foliolab-open-storage-mode'))keys.push(key);
 }
 for(const key of keys)storage.removeItem(key);
 observedStorage.set(storage,null);
 return keys.length;
}
/** Old pre-migration snapshots can retain credentials after the current model was cleaned. */
export function purgeLegacySnapshots(storage=globalThis.localStorage){
 for(const version of [1,2])storage.removeItem(STORE_KEY+'-premigration-v'+version);
}

export const TYPES={etf:'ETF',stock:'Aktie',fund:'Fonds',crypto:'Krypto',cash:'Guthaben',other:'Sonstiges'};
export const KINDS=Object.keys(TYPES);
export const POSITION_CURRENCIES=Object.freeze(['EUR','USD','CHF','GBP','CAD','AUD','JPY','SEK','NOK','DKK','PLN','CZK','HUF','NZD','SGD']);
export const defaultSettings=()=>({currency:'EUR',alphaVantageKey:'',marketstackKey:'',securitySource:'auto',coinGeckoKey:'',etherscanKey:'',binplorerKey:'',solanaRpc:'https://solana-rpc.publicnode.com',showSmall:true,autoRefresh:'daily',lastAccountId:'',publicInstrumentEndpoint:'',eodhdWorkerEndpoint:'',eodhdWorkerAccessToken:'',allocationPlan:null});
export const blankModel=()=>({version:3,journalHistoryVersion:JOURNAL_HISTORY_VERSION,providers:[],accounts:[],assets:[],positions:[],bookings:[],journalEntries:[],openingPositions:[],externalCashFlows:[],snapshots:[],priceHistories:Object.create(null),performanceFlowTrackingSince:null,settings:defaultSettings()});
const cleanString=(s,max=120)=>String(s??'').trim().slice(0,max);
export const uid=()=>globalThis.crypto?.randomUUID?.()??`id-${Date.now()}-${Math.random().toString(36).slice(2)}`;
export function number(v){if(typeof v==='string')v=v.trim().replace(/\s/g,'').replace(',','.');const n=Number(v);return Number.isFinite(n)?n:NaN;}
export function safeNumber(v,min=0,max=1e18){const n=number(v);if(!Number.isFinite(n)||n<min||n>max)throw Error(`Bitte eine gültige Zahl zwischen ${min} und ${max} eingeben.`);return n;}
export function createProvider(v){const name=cleanString(v.name,80);if(!name)throw Error('Bitte einen Anbieternamen eingeben.');return {id:v.id||uid(),name,type:['broker','bank','wallet','other'].includes(v.type)?v.type:'other'};}

/** @typedef {'securities'|'checking'|'savings'|'exchange'|'wallet'|'other'} AccountType */
/** @typedef {{id:string,providerId:string,name:string,type:AccountType,currency:string}} Account */
/** Create a distinct custody/account record under a provider; providers can own many accounts. */
export function createAccount(v,model){
  if(!model.providers.some(p=>p.id===v.providerId))throw Error('Unbekannter Anbieter für dieses Konto.');
  const name=cleanString(v.name,100);if(!name)throw Error('Bitte einen Kontonamen eingeben.');
  const type=['securities','checking','savings','exchange','wallet','other'].includes(v.type)?v.type:'other';
  const currency=cleanString(v.currency||'EUR',3).toUpperCase();
  if(!/^[A-Z]{3}$/.test(currency))throw Error('Ungültige Kontowährung.');
  const cashTerms=normalizeCashTerms(v.cashTerms),interestTerms=normalizeInterestTerms(v.interestTerms);
  return {id:v.id||uid(),providerId:v.providerId,name,type,currency,...(cashTerms?{cashTerms}:{}),...(interestTerms?{interestTerms}:{})};
}
export const suggestedAccountType=kind=>({etf:'securities',stock:'securities',fund:'securities',crypto:'wallet',cash:'savings'})[kind]||'other';
function defaultAccount(model,providerId,id){
  const provider=model.providers.find(p=>p.id===providerId);
  if(!provider)throw Error('Unbekannter Anbieter.');
  const existing=model.accounts.find(a=>a.providerId===providerId);
  if(existing)return existing;
  const type={broker:'securities',bank:'savings',wallet:'wallet'}[provider.type]||'other';
  const account=createAccount({id,providerId,name:provider.type==='wallet'?'Wallet':provider.type==='bank'?'Guthabenkonto':provider.type==='broker'?'Depot':'Standardkonto',type},model);
  model.accounts.push(account);return account;
}
export function validateWallet(wallet){if(!wallet?.enabled)return null;const chain=cleanString(wallet.chain,20);const address=cleanString(wallet.address,180);const contract=cleanString(wallet.contract,120);const error='Ungültige öffentliche Wallet-Adresse. Keine privaten Schlüssel eingeben.';
  if(/\b(seed|mnemonic|xprv|yprv|zprv)\b/i.test(address)||/^(xprv|yprv|zprv)/i.test(address))throw Error(error);
  if(chain==='btc-hd'&&!/^(xpub|ypub|zpub)[1-9A-HJ-NP-Za-km-z]{90,120}$/.test(address))throw Error('Bitcoin-HD: bitte öffentlichen Account-xpub/ypub/zpub eingeben.');
  if(chain==='btc'&&!(/^(bc1[ac-hj-np-z02-9]{11,87}|[13][a-km-zA-HJ-NP-Z1-9]{24,47})$/.test(address)))throw Error(error);
  if((chain==='evm'||chain==='erc20')&&!/^0x[a-fA-F0-9]{40}$/.test(address))throw Error(error);
  if(chain==='erc20'&&!/^0x[a-fA-F0-9]{40}$/.test(contract))throw Error('Bitte eine ERC-20-Contract-Adresse angeben.');
  if(['sol','spl','sol-stake'].includes(chain)&&!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address))throw Error(error);
  if(['cosmos','cosmos-stake','cosmos-unbonding','hedera','near','near-locked'].includes(chain))validateNativeStakingAddress(chain.startsWith('cosmos')?'cosmos':chain.startsWith('near')?'near':'hedera',address);
  if(chain==='sonic-stake'&&!/^0x[0-9a-fA-F]{40}$/.test(address))throw Error(error);if(['xrp','xrp-token'].includes(chain)&&!/^r[1-9A-HJ-NP-Za-km-z]{24,34}$/.test(address))throw Error(error);
  if(chain==='xrp-token'&&!/^r[1-9A-HJ-NP-Za-km-z]{24,34}:(?:[A-Z0-9]{3}|[A-Fa-f0-9]{40})$/.test(contract))throw Error('Ungültiger XRP-Token-Identifier.');
  if(chain==='spl'&&!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(contract))throw Error('Bitte eine SPL-Mint-Adresse angeben.');
  if(chain==='sol-stake'&&!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(contract))throw Error('Ungültige Solana-Stake-Adresse.');
  if(['cosmos-stake','cosmos-unbonding'].includes(chain)&&!/^cosmosvaloper1[023456789acdefghjklmnpqrstuvwxyz]{20,80}$/.test(contract))throw Error('Ungültige Cosmos-Validator-ID.');
  if(chain==='sonic-stake'&&!/^[1-9]\d{0,5}$/.test(contract))throw Error('Ungültige Sonic-Validator-ID.');
  if(!['btc','btc-hd','evm','erc20','sol','spl','sol-stake','sonic-stake','cosmos','cosmos-stake','cosmos-unbonding','hedera','near','near-locked','xrp','xrp-token'].includes(chain))throw Error('Nicht unterstütztes Wallet-Netzwerk.');
  const decimals=(chain==='erc20'||chain==='spl'||chain==='xrp-token')?safeNumber(wallet.decimals??18,0,30):['btc','btc-hd'].includes(chain)?8:['sol','sol-stake'].includes(chain)?9:['cosmos','cosmos-stake','cosmos-unbonding','xrp'].includes(chain)?6:chain==='hedera'?8:['near','near-locked'].includes(chain)?24:18;
  const chainId=['evm','erc20'].includes(chain)?safeNumber(wallet.chainId??1,1,1e9):undefined;
  const addressType=chain==='btc-hd'?cleanString(wallet.addressType||'auto',25):undefined;
  if(chain==='btc-hd'&&!['auto','p2wpkh','p2sh-p2wpkh','p2pkh'].includes(addressType))throw Error('Unbekannter Bitcoin-HD-Adresstyp.');
  return {enabled:true,chain,address,contract,decimals,chainId,addressType};
}
// Local record metadata only. Never infer a wallet, balance or transaction.
const nativeWalletLinks=new Map([
 ['bitcoin',{symbol:'BTC',coinId:'bitcoin',chains:['btc','btc-hd']}],
 ['ethereum',{symbol:'ETH',coinId:'ethereum',chains:['evm']}],
 ['solana',{symbol:'SOL',coinId:'solana',chains:['sol']}],
 ['xrp ledger',{symbol:'XRP',coinId:'ripple',chains:['xrp']}],
]);
// Return the exact additional fields of a confirmed local binding. Keep the
// W07 instrument and the original (possibly empty) coinId on both sides.
function walletLinkFields(p,link){
 const {network,chain,chainId,coinId,contract,decimals}=link;
 const native=nativeWalletLinks.get(network);
 if(native&&p.symbol===native.symbol&&native.chains.includes(chain)){
  if(coinId!==''&&coinId!==native.coinId)return;
  if(chain==='evm')return chainId===1?['chainId']:undefined;
  return chain==='btc-hd'?['addressType']:[];
 }
 // A directory ID can also occur on a delegated position. Check the name
 // independently and accept only the network and known setup annotations.
 if(typeof coinId!=='string'||typeof p.name!=='string'||!p.name.trim()||
    p.assetId!=='asset:'+encodeURIComponent(assetKey(p))||
    !/^Netzwerk: [^·]+(?: · (?:Teilbestand|Gerundete Menge) am \d{4}-\d{2}-\d{2})*$/.test(p.notes)||
    ['chain','chainId','contract','decimals','validatorId'].some(key=>Object.hasOwn(p,key)))return;
 const coin=registryCoin(p);
 if(!coin||coin.symbol!==p.symbol)return;
 if(coinId&&p.name.toUpperCase()!==p.symbol&&!registryCoin({...p,coinId:''}))return;
 if(p.symbol==='S'){
  // Accept the registry and adapter labels without rewriting the W07 instrument.
  if(coin.chain==='sonic'&&(network==='sonic'||network==='sonic mainnet')&&
     chain==='evm'&&chainId===146&&link.freeNative===true&&p.economicRole==='standard')
   return ['chainId','freeNative'];
  return;
 }
 if(coin.chain!==network)return;
 // STETH uses the registry's Ethereum fallback reference. LINK's full
 // contract comes from its existing evidence reader, never from setup.
 const token=p.symbol==='STETH'?coin.contract:p.symbol==='LINK'?LINK_CONTRACT:null;
 if(token&&contract===token&&chain==='erc20'&&chainId===1&&decimals===18&&
    (p.economicRole==='standard'||p.symbol==='STETH'&&p.economicRole==='liquid-staking'))
  return ['chainId','contract','decimals'];
}
export function validateWalletLinks(data,links){
 const invalid=()=>{throw Error('Wallet-Verknüpfung passt nicht eindeutig zum gespeicherten Bestand.');};
 if(!Array.isArray(links)||links.length>data.positions.length||Object.keys(links).length!==links.length)invalid();
 const providers=new Set(data.providers.map(p=>p.id));
 const accounts=new Map(data.accounts.map(a=>[a.id,a]));
 if(providers.size!==data.providers.length||accounts.size!==data.accounts.length)invalid();
 const positions=new Map(),identities=new Map(),holdings=new Set(),linked=new Set();
 const sonicByAccount=new Map();
 for(const p of data.positions){
  if(positions.has(p.id))invalid();
  positions.set(p.id,p);
  // A second S may be a delegation or an unbound legacy holding with no
  // W07 instrument. An explicit free-native flag cannot disambiguate it.
  if(p.kind==='crypto'&&p.symbol==='S')
   sonicByAccount.set(p.accountId,sonicByAccount.has(p.accountId)?null:p.id);
  if(p.wallet?.enabled)holdings.add(walletHoldingKey(p.wallet));
  const instrument=holdingInstrument(p,accounts.get(p.accountId));
  if(!instrument)continue;
  const key=JSON.stringify([p.accountId,instrument]);
  identities.set(key,identities.has(key)?null:p.id);
 }
 for(const link of links){
  if(!link||Object.getPrototypeOf(link)!==Object.prototype)invalid();
  const {positionId,accountId,providerId,network,instrument,coinId,chain,address,chainId,addressType}=link;
  if(![positionId,accountId,providerId].every(id=>typeof id==='string'&&id.trim()))invalid();
  const p=positions.get(positionId);
  if(!p||!providers.has(providerId)||p.kind!=='crypto'||p.archived||p.wallet||p.quantity<0||linked.has(positionId)||
     p.providerId!==providerId||p.accountId!==accountId||p.coinId!==coinId||
     instrument!==JSON.stringify([p.symbol,network])||identities.get(JSON.stringify([accountId,instrument]))!==positionId)invalid();
  const extra=walletLinkFields(p,link);
  if(!extra||typeof address!=='string'||p.symbol==='S'&&sonicByAccount.get(accountId)!==positionId)invalid();
  const fields=['accountId','address','chain','coinId','instrument','network','positionId','providerId',...extra];
  if(Object.keys(link).length!==fields.length||!fields.every(key=>Object.hasOwn(link,key)))invalid();
  const wallet=validateWallet({enabled:true,chain,address,chainId,addressType,contract:link.contract,decimals:link.decimals});
  const key=walletHoldingKey(wallet);
  if(address!==wallet.address||addressType!==wallet.addressType||holdings.has(key))invalid();
  linked.add(positionId);
  holdings.add(key);
 }
}

export function createPosition(v,model,{legacyFX=false,allowUncovered=false}={}){if(v.archived!==undefined&&typeof v.archived!=='boolean')throw Error('Ungültige Archivmarkierung.');const name=cleanString(v.name,110);if(!name)throw Error('Bitte einen Positionsnamen eingeben.');if(!model.providers.some(x=>x.id===v.providerId))throw Error('Bitte einen gültigen Anbieter auswählen.');
  model.accounts??=[];const account=v.accountId?model.accounts.find(a=>a.id===v.accountId):defaultAccount(model,v.providerId);if(!account||account.providerId!==v.providerId)throw Error('Bitte ein Konto dieses Anbieters auswählen.');
  const mic=cleanString(v.mic,8).toUpperCase();
  if(mic&&!/^[A-Z0-9]{4}$/.test(mic))throw Error('Börsen-MIC muss aus vier Zeichen bestehen.');
  for(const value of [v.quantity,v.quantityExact,v.fxRate,v.fxRateExact]){
    if(value!=null&&typeof value!=='string'&&typeof value!=='number'&&typeof value!=='bigint')throw Error('Positionsmenge und Wechselkurs dürfen keine strukturierten oder booleschen Werte enthalten.');
  }
  const kind=KINDS.includes(v.kind)?v.kind:'other';
  const wallet=kind==='crypto'?validateWallet(v.wallet):null;
  const math=quantityMath(wallet);
  const quantityExact=math.exact(math.units(v.quantityExact??v.quantity??0));const quantity=safeNumber(quantityExact,allowUncovered?-1e18:0);
  const priceInput=v.price??0;
  if(!['string','number'].includes(typeof priceInput))throw Error('Der Kurs muss eine Zahl sein; boolesche oder strukturierte Werte sind ungültig.');
  if(v.priceExact!=null&&!['string','number'].includes(typeof v.priceExact))throw Error('Der exakte Kurs muss eine Zahl sein; boolesche oder strukturierte Werte sind ungültig.');
  const price=safeNumber(priceInput);const currency=POSITION_CURRENCIES.includes(v.currency)?v.currency:'EUR';const fx=normalizePositionFX({...v,currency},{legacy:legacyFX}),fxRate=fx.fxRate;
  const managementSource=wallet?.enabled?'wallet':v.managementSource==='transactions'?'transactions':'manual';
  assertWalletHoldingAvailable(model,{id:v.id,wallet,valuationMode:v.valuationMode,representedByPositionId:v.representedByPositionId});
  const costBasisExact=v.costBasisExact==null?(v.costBasisEUR==null||v.costBasisEUR===''?null:exact(units(v.costBasisEUR))):exact(units(v.costBasisExact));
  const costBasisEUR=costBasisExact==null?null:safeNumber(costBasisExact);
  const realizedPnLExact=v.realizedPnLExact==null?(v.realizedPnLEUR==null?null:exact(units(v.realizedPnLEUR))):exact(units(v.realizedPnLExact));
  const realizedPnLEUR=realizedPnLExact==null?null:number(realizedPnLExact);
  if(realizedPnLEUR!=null&&!Number.isFinite(realizedPnLEUR))throw Error('Ungültiger realisierter Gewinn.');
  // Preserve decimal input before the approximate display conversion.
  const exactPriceInput=typeof priceInput==='string'&&priceInput.trim()?priceInput.replace(/\s/g,'').replace(',','.').replace(/^([+-]?)\./,(_,sign)=>sign+'0.').replace(/\.(?=e|$)/i,'.0'):price;
  const priceExact=v.priceExact==null?exact(units(exactPriceInput)):exact(units(v.priceExact));
  const identity=normalizeLegacyCoinId({kind,name,symbol:v.symbol,coinId:v.coinId,coinIdMigration:v.coinIdMigration});
  const statement=v.depotStatement;
  if(statement!==undefined&&(!statement||!['etf','stock','fund'].includes(kind)||currency!=='EUR'||managementSource!=='transactions'||
    statement.accountId!==account.id||statement.isin!==v.isin||!validCalendarDate(statement.date)||
    !/^flatex-native-v1:depot:[a-f0-9]{64}$/.test(statement.sourceId)||
    Object.keys(statement).sort().join(',')!=='accountId,date,isin,price,quantity,sourceId'||
    [statement.quantity,statement.price].some(n=>typeof n!=='string'||units(n)<=0n||exact(units(n))!==n)))
   throw Error('Ungültiger Stichtagsbestand.');
  if(v.inventoryOpen!==undefined&&(v.inventoryOpen!==true||!['etf','stock','fund'].includes(kind)||managementSource!=='transactions'))
   throw Error('Ungültige offene Depotmenge.');
  if(v.cashOpenFrom!==undefined&&(kind!=='cash'||v.cashOpenFrom!=='unknown'&&!validCalendarDate(v.cashOpenFrom)))
   throw Error('Ungültiger Beginn einer offenen Kontoprüfung.');
  return {...(typeof v.archived==='boolean'?{archived:v.archived}:{}),id:v.id||uid(),providerId:v.providerId,accountId:account.id,managementSource,costBasisEUR,costBasisExact,realizedPnLEUR,realizedPnLExact,priceExact,priceStatus:cleanString(normalizeLegacyQuoteText(v.priceStatus),120)||null,fxUpdatedAt:cleanString(v.fxUpdatedAt,40)||null,assetId:cleanString(v.assetId,220)||null,kind,name,mic,listingId:cleanString(v.listingId,400)||null,
    ...(cleanString(v.listingSource,120)?{listingSource:cleanString(v.listingSource,120)}:{}),
    economicRole:cleanString(v.economicRole,30)||'standard',valuationMode:cleanString(v.valuationMode,20)||'included',representedByPositionId:cleanString(v.representedByPositionId,120)||null,
    quoteSource:cleanString(v.quoteSource,70)||null,quoteAsOf:cleanString(v.quoteAsOf,45)||null,
    quoteFetchedAt:cleanString(v.quoteFetchedAt,45)||null,quoteQuality:cleanString(v.quoteQuality,45)||null,
    fxSource:cleanString(v.fxSource,70)||null,fxRateDate:cleanString(v.fxRateDate,20)||null,
    fxRateExact:fx.fxRateExact,
    eodhdSymbol:cleanString(v.eodhdSymbol,45).toUpperCase(),fmpSymbol:cleanString(v.fmpSymbol,45).toUpperCase(),tradingViewSymbol:cleanString(v.tradingViewSymbol,48).toUpperCase(),
    exchange:cleanString(v.exchange,60),symbol:cleanString(v.symbol,32).toUpperCase(),isin:cleanString(v.isin,20).toUpperCase(),coinId:cleanString(identity.id,110),coinIdMigration:identity.migration,quantity,quantityExact,price,currency,fxRate,wallet,updatedAt:cleanString(v.updatedAt,40)||null,...(wallet?.enabled&&typeof v.balanceObservedAt==='string'&&Number.isFinite(Date.parse(v.balanceObservedAt))?{balanceObservedAt:new Date(v.balanceObservedAt).toISOString()}:{}),notes:cleanString(v.notes,300),...(statement?{depotStatement:{...statement}}:{}),...(v.inventoryOpen?{inventoryOpen:true}:{}),...(v.cashOpenFrom?{cashOpenFrom:v.cashOpenFrom}:{})};
}
// New native import positions only. rebuildAssets derives the listing from the symbol.
export function createImportedEURCash({id,providerId,accountId,name='EUR'},model){
  return createPosition({id,providerId,accountId,name,kind:'cash',currency:'EUR',symbol:'EUR',
    price:1,managementSource:'transactions'},model);
}
export function grossValueEUR(p){const v=grossPositionValueExact(p);return v===null?null:Number(v);}
export function valueEUR(p){const v=signedPositionValueExact(p);return v===null?null:Number(v);}
export function totalExactEUR(model){return positionValuation(model.positions).totalExactEUR;}
export function totalEUR(model){const v=totalExactEUR(model);return v===null?null:Number(v);}
export function gainSummary(model){let unrealized=0,realized=0,withBasis=0,withRealized=0;for(const p of model.positions){const v=valueEUR(p);if(p.costBasisEUR!=null&&v!==null){unrealized+=v-p.costBasisEUR;withBasis++;}if(p.realizedPnLEUR!=null){realized+=p.realizedPnLEUR;withRealized++;}}const missingFX=model.positions.some(p=>signedPositionValueExact(p)===null);return {unrealized:missingFX?null:unrealized,...(missingFX?{knownUnrealized:unrealized}:{}),realized,withBasis,withRealized,unvalued:model.positions.length-withBasis};}
export function groupByKind(model){return Object.entries(TYPES).map(([key,name])=>{const v=positionValuation(model.positions.filter(p=>p.kind===key));return {key,name,total:v.totalExactEUR===null?null:Number(v.totalExactEUR),...(v.totalExactEUR===null?{knownTotal:Number(v.knownTotalExactEUR)}:{})};}).filter(x=>x.total===null||x.total>0);}
/**
 * Historical valuations may ONLY be recorded when their value is explicitly supplied.
 * A backdated snapshot cannot use today's portfolio prices or balances.
 */
export function snapshot(model,date=new Date().toISOString().slice(0,10),note='',options={}){
 if(!/^\d{4}-\d\d-\d\d$/.test(date)||Number.isNaN(Date.parse(date))||new Date(date+'T12:00:00Z').toISOString().slice(0,10)!==date)throw Error('Ungültiges Datum.');
 const today=new Date().toISOString().slice(0,10);
 if(date>today)throw Error('Zukünftige Bewertungen sind nicht möglich.');
 const manual=options.manualTotalEUR!=null&&String(options.manualTotalEUR).trim()!=='';
 if(date!==today&&!manual)throw Error('Für historische Bewertungen bitte den tatsächlich damals bekannten Portfoliowert eingeben; heutige Kurse sind keine historischen Daten.');
 const amountExact=manual?exact(units(options.manualTotalEUR)):totalExactEUR(model);
 // No numeric snapshot can represent an unknown full EUR total. Preserve all
 // existing observations and do not create a fictitious zero/partial endpoint.
 if(amountExact===null)return null;
 // Net liabilities may lead to a legitimate negative portfolio value.
 const amount=Number(amountExact),recordedAt=new Date().toISOString();
 const partial=!manual&&(model.positions.some(p=>!automaticValuationConfirmed(p))||duplicateWalletHoldings(model).length>0);
 const valuationStatus=manual?'manual':partial?'partial':'observed',source=manual?'manual':'current';
 const byAccount=manual?null:(()=>{const totals=Object.fromEntries(model.accounts.map(a=>[a.id,0]));for(const p of model.positions)if(Object.hasOwn(totals,p.accountId))totals[p.accountId]+=valueEUR(p);return totals;})();
 const byPosition=manual?null:currentPositionValues(model);
 const quoteTimes=manual?[]:model.positions.filter(p=>p.updatedAt).map(p=>({positionId:p.id,updatedAt:p.updatedAt,quoteAsOf:p.quoteAsOf||null,quoteSource:p.quoteSource||null,fxRateDate:p.fxRateDate||null}));
 const existing=model.snapshots.find(x=>x.date===date);
 if(existing){
   // Preserve preceding versions rather than silently rewriting historical evidence.
   existing.revisions??=[];
   existing.revisions.push({recordedAt:existing.recordedAt||null,totalEURExact:existing.totalEURExact??String(existing.total),valuationStatus:existing.valuationStatus||'unknown',source:existing.source||'legacy'});
   Object.assign(existing,{total:amount,totalEURExact:amountExact,recordedAt,valuationStatus,source,byAccount,byPosition,quoteTimes,note:cleanString(note||existing.note,180)});
 }else model.snapshots.push({id:uid(),date,recordedAt,total:amount,totalEURExact:amountExact,valuationStatus,source,byAccount,byPosition,quoteTimes,revisions:[],note:cleanString(note,180)});
 model.snapshots.sort((a,b)=>a.date.localeCompare(b.date));
 return amount;
}
/** Transactions modify shares but never overwrite the independent market quote. */
export function addBooking(model,v){const entry=executeTransaction(model,{...v,type:v.type||'buy'});return model.positions.find(p=>p.id===entry.positionId);}

// Do not accept normalized dates like 2026-02-30 as valid financial records.
// Shared pure calendar validation retains exact financial-day semantics.
// Reject contradictory financial representations before restoring a portfolio.
// Both fields originate from the same 18-decimal fixed-point value; comparing their\n// numeric representations catches even a one-wei discrepancy.
const exactMatchesDisplay=(display,precise)=>{
 if(!['number','string'].includes(typeof display)||String(display).trim()===''||!Number.isFinite(Number(display)))return false;
 if(precise==null)return true;
 try{
  const shown=Number(display),expected=Number(exact(units(precise)));
  return Number.isFinite(shown)&&Number.isFinite(expected)&&
   shown===expected;
 }catch{return false;}
};
const uniqueIds=(array,label)=>{const ids=new Set();for(const x of array){if(!x.id||ids.has(x.id))throw Error('Doppelte oder leere ID bei '+label+'.');ids.add(x.id);}};
// SW625 discards unknown opening fields but rejects unknown data versions.
// Protect only serialized setup observations. In memory the archive, source
// and journal contracts retain their own versions and validation rules.
export const SETUP_DATA_VERSION=7;
export const OBSERVATION_DATA_VERSION=8;
const hasSetup=data=>Array.isArray(data?.openingPositions)&&data.openingPositions.some(o=>o?.setupObservation===true);
export const ETF_DATA_VERSION=10;
function invalidETF(){throw Error('Ungültiges ETF-Planformat oder widersprüchliche Datenversion.');}

// Only the persisted envelope carries v10. The economic model continues to
// use its own base version. A Map survives structuredClone and cannot be
// supplied as an unversioned JSON property. Empty means explicitly removed.
export function modelETFPlan(model){
 const state=model.etfPlans;
 if(!Object.hasOwn(model,'etfPlans'))return undefined;
 if(!(state instanceof Map)||state.size>1)invalidETF();
 if(!state.size)return null;
 const [[accountId,targets]]=state;
 return checkedETFPlan({kind:'etf',accountId,targets},model);
}

export function checkedETFPlan(plan,model,{requireCoverage=false}={}){
 if(plan===null)return null;
 if(plan?.kind!=='etf'||Object.keys(plan).sort().join()!=='accountId,kind,targets'||
    !Array.isArray(plan.targets)||plan.targets.length>5000||
    plan.targets.some(t=>!t||Object.keys(t).sort().join()!=='id,weight'))invalidETF();
 const {accountId,targets}=validateAllocationPlan({...plan,kind:'instrument'});
 const positions=model.positions.filter(p=>p.kind==='etf');
 const basis=allocationPlanBasis({positions,accounts:model.accounts,providers:model.providers},'instrument',accountId);
 if(accountId&&!model.accounts.some(a=>a.id===accountId))invalidETF();
 if(requireCoverage&&basis.rows.size!==targets.length)throw Error('ETF-Zuordnung oder Zielgewicht fehlt.');
 for(const {id} of targets){
  if(!id.startsWith('security:isin:')||!basis.rows.get(id)?.selectable)invalidETF();
 }
 return {kind:'etf',accountId,targets};
}

// AP06 exports one import pre-state. Never allow a nested backup to
// introduce a protected format, drop one or change the plan behind an undo.
function assertETFUndo(data){
 const before=data?.importUndo?.before;
 if(data?.importUndo===undefined||!(data.version===ETF_DATA_VERSION||data.etfPlans||
    before?.version===ETF_DATA_VERSION||before?.etfPlan!==undefined||before?.etfPlans))return;
 if(!before||before.importUndo!==undefined||before.version!==ETF_DATA_VERSION)invalidETF();
 const plan=data.version===ETF_DATA_VERSION?checkedETFPlan(data.etfPlan,data):modelETFPlan(data);
 if(JSON.stringify(modelETFPlan(safeImport(before)))!==JSON.stringify(plan))invalidETF();
}

function unwrapETF(data){
 if(data?.version!==ETF_DATA_VERSION){
  if(data&&(Object.hasOwn(data,'etfBaseVersion')||Object.hasOwn(data,'etfPlan')))invalidETF();
  return data;
 }
 const {etfBaseVersion,etfPlan,...rest}=data;
 if(![3,4,5,6,7,8].includes(etfBaseVersion)||!Object.hasOwn(data,'etfPlan')||
    data.settings?.etfPlan!==undefined||data.settings?.allocationPlan?.etfPlan!==undefined||
    Object.hasOwn(data,'etfPlans')||data.journalHistoryVersion!==JOURNAL_HISTORY_VERSION||
    (data.holdingObservations!==undefined)!==(etfBaseVersion===8)||
    (etfBaseVersion!==8&&hasSetup(data)!==(etfBaseVersion===7)))invalidETF();
 const plan=checkedETFPlan(etfPlan,rest);
 return {...rest,version:etfBaseVersion,etfPlans:new Map(plan?[[plan.accountId,plan.targets]]:[])};
}

// Reject record metadata in the economic model and the exported Undo snapshot.
function assertNoWalletLinks(data){
 for(const source of [data,data?.importUndo,data?.importUndo?.operation,data?.importUndo?.before]){
  if(source&&(Object.hasOwn(source,'walletLinks')||Object.hasOwn(source,'etfProtected')||source.settings&&Object.hasOwn(source.settings,'walletLinks')||
     Array.isArray(source.positions)&&source.positions.some(p=>p&&Object.hasOwn(p,'walletLinks'))))
   throw Error('Wallet-Verknüpfungen gehören nicht in die Portfoliodaten.');
 }
}

export function storedPortfolio(data){
 assertNoWalletLinks(data);
 assertETFUndo(data);
 const unwrapped=unwrapETF(data);
 const plan=modelETFPlan(unwrapped);
 if(plan===undefined)return storedBase(data);
 const {etfPlans,...base}=unwrapped;
 const stored=storedBase(base);
 if(![3,4,5,6,7,8].includes(stored.version)||stored.journalHistoryVersion!==JOURNAL_HISTORY_VERSION)invalidETF();
 return {...stored,version:ETF_DATA_VERSION,etfBaseVersion:stored.version,etfPlan:plan};
}

function storedBase(data){
 if(data.holdingObservations!==undefined&&data.version!==OBSERVATION_DATA_VERSION){
  const base=decodedPortfolio(data);
  return {...base,version:OBSERVATION_DATA_VERSION,observationBaseVersion:base.version};
 }
 if(!hasSetup(data)||data.version===SETUP_DATA_VERSION||data.version===OBSERVATION_DATA_VERSION)return data;
 return {...data,version:SETUP_DATA_VERSION,setupBaseVersion:data.version};
}
function decodedPortfolio(data){
 assertNoWalletLinks(data);
 assertETFUndo(data);
 if(data&&Object.hasOwn(data,'etfPlans'))modelETFPlan(data);
 data=unwrapETF(data);
 if(data?.version===OBSERVATION_DATA_VERSION){
  const {observationBaseVersion,...rest}=data;
  if(![3,4,5,6].includes(observationBaseVersion)||!data.holdingObservations||
     data.setupBaseVersion!==undefined||data.journalHistoryVersion!==JOURNAL_HISTORY_VERSION)
   throw Error('Bestandsnachweise unvollständig. Bitte eine unveränderte Sicherung verwenden.');
  return {...rest,version:observationBaseVersion};
 }
 if(data?.observationBaseVersion!==undefined||data?.version===SETUP_DATA_VERSION&&data.holdingObservations!==undefined)
  throw Error('Widersprüchliche Datenversion der Bestandsnachweise.');
 if(data?.version!==SETUP_DATA_VERSION){
  if(data?.setupBaseVersion!==undefined)throw Error('Widersprüchliche Datenversion des Bestandsnachweises.');
  return data;
 }
 const {setupBaseVersion,...rest}=data;
 if(![3,4,5,6].includes(setupBaseVersion)||!hasSetup(data)||data.journalHistoryVersion!==JOURNAL_HISTORY_VERSION)
  throw Error('Bestandsnachweis unvollständig. Bitte eine unveränderte Sicherung verwenden.');
 return {...rest,version:setupBaseVersion};
}

/** Opt into a future-rejecting format before introducing economic/source contracts older clients would drop. */
export function assertDataVersion(model){
 model=decodedPortfolio(model);
 if(model?.holdingObservations!==undefined){
  if(model.journalHistoryVersion!==JOURNAL_HISTORY_VERSION||model.positions.some(p=>p.observation))
   throw Error('Bestandsnachweis benötigt das unveränderte Journal.');
  validateHoldingObservations(model);
 }
 if(model?.version===6){validateCSVSourceState(model.csvSourceState,model);return;}
 if(model?.csvSourceState!==undefined)throw Error('CSV-Quellenbindungen benötigen Datenversion 6.');
 if(![3,4,5].includes(model?.version)||(model.version!==5&&(model.version===4)!==(model.bookingPresentation!==undefined))||(hasUnifiedBitcoinState(model)||hasBitpandaWithdrawals(model)||hasKrakenEthereumState(model)||hasKrakenSolanaState(model)||hasFlatexNetState(model))!==(model.version===5))throw Error('Datenversion und geschützte Import-/Archivmetadaten widersprechen sich.');
}
/** Importiert v1/v2-Backups ohne erfundene Transaktionen als dokumentierte v3-Eröffnungsbestände. */
export function safeImport(raw,{migrate=false,report=null}={}){
  if(migrate){
   const {model,message}=migratePortfolio(raw);
   if(report)report.message=message;
   return model;
  }
  raw=decodedPortfolio(raw);
  if(raw?.journalHistoryVersion===JOURNAL_HISTORY_VERSION&&!Object.hasOwn(raw,'snapshots'))raw={...raw,snapshots:[]};
  // Archive-capable portfolios opt into v4 only on explicit archive commit.
  // v190 and older reject this marker before ignoring unknown display metadata.
  const sourceFormat=raw?.version===6,unifiedFormat=raw?.version===5,archiveFormat=raw?.version===4;
  if(!sourceFormat&&raw?.csvSourceState!==undefined)throw Error('CSV-Quellenbindungen benötigen Datenversion 6.');
  if(unifiedFormat||sourceFormat)raw={...raw,version:3};
  if(archiveFormat){if(raw.bookingPresentation===undefined)throw Error('Archivformat benötigt vollständige Archivmetadaten.');raw={...raw,version:3};}
  else if(!unifiedFormat&&!sourceFormat&&raw?.bookingPresentation!==undefined)throw Error('Buchungsarchiv benötigt die neue Datenversion.');
  if(!raw||![1,2,3].includes(raw.version)||!Array.isArray(raw.providers)||!Array.isArray(raw.positions)||!Array.isArray(raw.snapshots))throw Error('Datei ist kein unterstütztes FolioLab-Backup.');
  if(raw.version>=2&&!Array.isArray(raw.accounts))throw Error('Die Kontendaten des Backups fehlen.');
  if(raw.providers.length>500||raw.positions.length>5000||raw.snapshots.length>15000||(raw.accounts||[]).length>2000||!Array.isArray(raw.bookings||[])||(raw.bookings||[]).length>25000||(raw.journalEntries||[]).length>25000||(raw.openingPositions||[]).length>5000)throw Error('Backup überschreitet die vorgesehenen Größenlimits oder ist beschädigt.');
  const m=blankModel();
  m.settings.allocationPlan=validateAllocationPlan(raw.settings?.allocationPlan);
  if(raw.journalHistoryVersion===undefined)delete m.journalHistoryVersion;
  else if(raw.journalHistoryVersion!==JOURNAL_HISTORY_VERSION)throw Error('Unbekannte Version der Verlaufsmigration.');
  if(raw.flatexNetRemovals!==undefined)m.flatexNetRemovals=structuredClone(raw.flatexNetRemovals);
  if(raw.walletHistory!==undefined)m.walletHistory=validateWalletHistory(raw.walletHistory);
  if(raw.purchaseEvidence!==undefined)m.purchaseEvidence=validatePurchaseEvidence(raw.purchaseEvidence);
  m.providers=raw.providers.map(createProvider);uniqueIds(m.providers,'Anbietern');
  if(raw.version>=2){m.accounts=raw.accounts.map(a=>createAccount(a,m));uniqueIds(m.accounts,'Konten');}
  // v1 stored holdings directly under providers; create a default account per provider.
  if(raw.version===1)for(const p of m.providers)defaultAccount(m,p.id,'legacy-account:'+sourceDigest(p.id));
  const uncoveredPositions=new Set(raw.journalEntries?.flatMap(entry=>(entry?.postings??[])
   .filter(post=>post?.uncovered===true).map(post=>post.positionId)));
  m.positions=raw.positions.map(p=>createPosition(enhanceKnownReferenceListing(p),m,
   {legacyFX:true,allowUncovered:uncoveredPositions.has(p.id)}));uniqueIds(m.positions,'Positionen');
  validateCosmosHistoryPositions(m.walletHistory,m.positions);
  if(raw.priceHistories!=null){
   if(typeof raw.priceHistories!=='object'||Array.isArray(raw.priceHistories))throw Error('Kurshistorien im Backup sind beschädigt.');
   const entries=Object.entries(raw.priceHistories);
   if(entries.length>500||entries.reduce((sum,[,v])=>sum+(Array.isArray(v?.points)?v.points.length:0),0)>100000)throw Error('Zu viele importierte Kursdaten.');
   for(const [id,h] of entries){
    const p=m.positions.find(p=>p.id===id);
    if(!p||!['etf','fund','stock','crypto'].includes(p.kind)||id==='__proto__'||id==='constructor')throw Error('Kurshistorie hat keinen gültigen Positionsbezug.');
    m.priceHistories[id]=validateImportedPriceHistory(h,p);
   }
  }
  if(raw.localBenchmarks!==undefined)m.localBenchmarks=validateLocalBenchmarks(raw.localBenchmarks);
  for(const p of m.positions)validateEconomicPosition(p,m);
  rebuildAssets(m);
  m.performanceFlowTrackingSince=validCalendarDate(raw.performanceFlowTrackingSince)?raw.performanceFlowTrackingSince:null;
  if(raw.externalCashFlows!=null&&!Array.isArray(raw.externalCashFlows))throw Error('Ungültige Cashflow-Historie.');
  m.externalCashFlows=(raw.externalCashFlows||[]).map(x=>{
   if(!x||!x.id||!validCalendarDate(x.date))throw Error('Cashflow-Historie: Datum fehlt.');
   const unknown=x.amountEUR===null&&x.amountExactEUR===null;
   if(!unknown&&!exactMatchesDisplay(x.amountEUR,x.amountExactEUR))throw Error('Cashflow-Historie: Betrag widersprüchlich.');
   return {id:cleanString(x.id,120),date:x.date,amountEUR:unknown?null:Number(x.amountEUR),amountExactEUR:unknown?null:exact(units(x.amountExactEUR??x.amountEUR))};
  });
  uniqueIds(m.externalCashFlows,'externen Geldflüssen');
  const positionById=new Map(m.positions.map(p=>[p.id,p]));
  const setupPositions=hasSetup(raw)?new Map(raw.positions.map(p=>[p.id,p])):null;
  if(setupPositions&&raw.version!==3)throw Error('Bestandsnachweis benötigt ein unterstütztes Datenformat.');
  let setupDate;
  m.openingPositions=raw.version===3&&Array.isArray(raw.openingPositions)?raw.openingPositions.map(x=>{
    const position=positionById.get(x?.positionId);
    if(!position)throw Error('Ungültiger Eröffnungsbestand.');
    const math=quantityMath(position.wallet);
    if(x.setupObservation!==undefined){
     const recorded=setupPositions?.get(x.positionId);
     if(x.setupObservation!==true||!recorded||!exactMatchesDisplay(recorded.quantity,recorded.quantityExact)||!validCalendarDate(x.asOf)||setupDate&&setupDate!==x.asOf||
        x.source!=='observed-opening'||position.managementSource!=='transactions'||math.units(x.quantityExact)<=0n||
        x.costBasisExact!=null||x.realizedPnLExact!=null||
        raw.journalHistoryVersion!==JOURNAL_HISTORY_VERSION)
      throw Error('Ungültiger Bestandsnachweis. Stichtag, Position und Menge prüfen.');
     setupDate=x.asOf;
    }
    return {...(x.setupObservation===true?{setupObservation:true}:{}),
     positionId:cleanString(x.positionId,120),quantityExact:math.exact(math.units(x.quantityExact)),costBasisExact:x.costBasisExact==null?null:exact(units(x.costBasisExact)),realizedPnLExact:x.realizedPnLExact==null?null:exact(units(x.realizedPnLExact)),source:'observed-opening',asOf:x.asOf==null?null:(validCalendarDate(x.asOf)?x.asOf:(()=>{throw Error('Ungültiges Eröffnungsdatum.');})())};
  }):[];
  if(raw.version<3)captureOpenings(m);
  if(raw.version===3){
    if(!Array.isArray(raw.journalEntries)||!Array.isArray(raw.openingPositions))throw Error('Journal oder Eröffnungsbestände fehlen.');
    m.journalEntries=raw.journalEntries.map(x=>structuredClone(validateJournalEntry(x)));
    uniqueIds(m.journalEntries,'Journal-Einträgen');
    const postingIds=new Set();
    for(const entry of m.journalEntries)for(const p of entry.postings){
      if(postingIds.has(p.id))throw Error('Doppelte Journal-Buchungs-ID.');
      postingIds.add(p.id);
    }
  }
  // A balanced journal can still contain orphaned *non-quantity* postings:
  // those must not silently survive an imported financial backup.
  const knownPositionIds=new Set(m.positions.map(p=>p.id));
  for(const entry of m.journalEntries)for(const posting of entry.postings){
    if(posting.positionId!=null&&!knownPositionIds.has(posting.positionId))
      throw Error('Backup: Journal referenziert eine nicht vorhandene Position.');
  }
  for(const p of m.positions)if(p.depotStatement){
   const o=m.openingPositions.find(o=>o.positionId===p.id);
   if(!o||o.asOf!==p.depotStatement.date||o.quantityExact!==p.depotStatement.quantity||
     m.journalEntries.some(e=>e.date<=o.asOf&&e.postings.some(t=>t.positionId===p.id)))
    throw Error('Depotauszug und Journal widersprechen sich.');
  }
  uniqueIds(m.openingPositions.map(x=>({id:x.positionId})),'Eröffnungsbeständen');
  m.bookings=(raw.bookings||[]).map(x=>{
    if(!x||typeof x!=='object'||!x.id||!x.positionId||!validCalendarDate(x.date)||!Number.isFinite(number(x.quantity))||!exactMatchesDisplay(x.quantity,x.quantityExact))throw Error('Ungültige Buchung oder widersprüchliche Menge im Backup.');
    const v=x.incomingValuation;
    if(v!==undefined&&(!v||x.type!=='deliver_in'||x.importSource?.sourceId!=='ledger-live-csv-v1'||
       Object.keys(v).sort().join(',')!=='basis,coinId,status,unitPriceEURExact'||
       !['estimated','unvalued'].includes(v.status)||!['daily','manual'].includes(v.basis)||
       typeof v.coinId!=='string'||!/^[a-z0-9-]{0,100}$/.test(v.coinId)||
       (v.status==='unvalued'?v.unitPriceEURExact!==null:
        !v.coinId||typeof v.unitPriceEURExact!=='string'||v.unitPriceEURExact.length>44||
        units(v.unitPriceEURExact)<=0n||exact(units(v.unitPriceEURExact))!==v.unitPriceEURExact)))
       throw Error('Ungültige Bewertung eines externen Ledger-Zugangs.');
    return {...x,notes:cleanString(x.notes,180),...(x.importSource==null?{}:{importSource:validateImportSource(x.importSource,x.accountId)})};
  });uniqueIds(m.bookings,'Buchungen');
  const journalById=new Map(m.journalEntries.map(x=>[x.id,x]));
  for(const booking of m.bookings){
    if(!knownPositionIds.has(booking.positionId))
      throw Error('Backup: Buchung referenziert eine nicht vorhandene Position.');
    for(const key of ['targetPositionId','cashPositionId']){
      if(booking[key]!=null&&booking[key]!==''&&!knownPositionIds.has(booking[key]))
        throw Error('Backup: Buchung enthält einen ungültigen Positionsbezug.');
    }
    if(booking.journalEntryId!=null&&booking.journalEntryId!==''){
      const linked=journalById.get(booking.journalEntryId);
      if(!linked||linked.type!==booking.type||linked.date!==booking.date||
         !linked.postings.some(posting=>posting.positionId===booking.positionId))
        throw Error('Backup: Buchung und zugeordneter Journal-Eintrag widersprechen sich.');
    }
  }
  const openingFlows=new Map(m.externalCashFlows.map(flow=>[flow.id,flow]));
  const openingPositions=new Set(),openingBookings=new Set();
  for(const booking of m.bookings){
   const journal=journalById.get(booking.journalEntryId);
   if(booking.opening===undefined&&journal?.opening===undefined)continue;
   const o=journal?.opening,posting=journal?.postings[0],position=positionById.get(booking.positionId),flow=openingFlows.get(booking.id);
   if(!o||!booking.opening||Object.keys(booking.opening).length!==Object.keys(o).length||Object.keys(o).some(key=>o[key]!==booking.opening[key])||
    !position||position.wallet?.enabled||(booking.type==='deposit')!==(position.kind==='cash')||booking.external!==true||
    booking.accountId!==position.accountId||posting.positionId!==position.id||posting.accountId!==position.accountId||
    posting.quantityDeltaExact!==booking.quantityExact||booking.feeEUR!==0||booking.taxEUR!==0||booking.cashPositionId!==null||
    booking.targetPositionId!==null||booking.transferMatch||!flow||flow.date!==booking.date||flow.amountExactEUR!==o.marketValueEURExact||
    booking.amountExactEUR!==(booking.type==='deposit'?o.marketValueEURExact:null)||openingPositions.has(position.id))
    throw Error('Eröffnung, Buchung und Kapitalzufluss widersprechen sich.');
   openingPositions.add(position.id);openingBookings.add(booking.id);
  }
  const unpricedCashFlows=new Set(m.bookings.filter(b=>journalById.get(b.journalEntryId)?.status===UNPRICED_KRAKEN_CASH&&
  ['deposit','withdraw'].includes(b.type)).map(b=>b.id));
 if(m.journalEntries.filter(journal=>journal.opening).length!==openingBookings.size||
   m.externalCashFlows.some(flow=>flow.amountEUR===null&&!openingBookings.has(flow.id)&&!unpricedCashFlows.has(flow.id)))
   throw Error('Kapitalzufluss ohne eindeutig zugeordnete Eröffnung.');
  const linkedJournals=new Set(m.bookings.map(b=>b.journalEntryId).filter(Boolean)),sequences=new Set();
  for(const entry of m.journalEntries){
    // Unlinked legacy journals without a sequence keep their existing reader path.
    if(entry.sequence==null&&!linkedJournals.has(entry.id))continue;
    if(!Number.isSafeInteger(entry.sequence)||entry.sequence<1||sequences.has(entry.sequence))throw Error('Backup: Journalreihenfolge ist ungültig oder nicht eindeutig.');
    sequences.add(entry.sequence);
  }
  validateTransferMatches(m);validateUnpricedUSDTransfers(m);validateKrakenMixedAllocations(m);validateKrakenFiatExchanges(m);validateFlatexNetSettlements(m);
  m.snapshots=raw.snapshots.map(x=>{
    if(!x||!x.id||!validCalendarDate(x.date)||!exactMatchesDisplay(x.total,x.totalEURExact))throw Error('Ungültiges Bewertungsdatum oder widersprüchlicher Betrag im Backup.');
    return {id:cleanString(x.id,120),date:x.date,total:safeNumber(x.total,-1e18,1e18),
      totalEURExact:exact(units(x.totalEURExact??x.total)),recordedAt:cleanString(x.recordedAt,40)||null,
      byAccount:x.byAccount&&typeof x.byAccount==='object'?structuredClone(x.byAccount):null,
      byPosition:(()=>{
        if(x.byPosition==null)return null;
        if(x.source!=='current'||!x.byPosition||typeof x.byPosition!=='object'||Array.isArray(x.byPosition))throw Error('Ungültige historische Einzelpositionswerte im Backup.');
        const entries=Object.entries(x.byPosition);
        if(entries.length>5000)throw Error('Zu viele historische Einzelpositionswerte.');
        const values=Object.create(null);
        for(const [positionId,amount] of entries){
          if(!positionId||positionId.length>120||positionId==='__proto__'||positionId==='constructor')throw Error('Ungültiger Positionsbezug im historischen Verlauf.');
          values[positionId]=exact(units(amount));
        }
        return values;
      })(),
      valuationStatus:raw.version<3?'legacy-unverified':cleanString(x.valuationStatus,40)||'unknown',
      source:raw.version<3?'legacy':cleanString(x.source,40)||'unknown',
      quoteTimes:Array.isArray(x.quoteTimes)?structuredClone(x.quoteTimes):[],
      revisions:Array.isArray(x.revisions)?structuredClone(x.revisions):[],
      note:cleanString(x.note,180)};
  }).sort((a,b)=>a.date.localeCompare(b.date));uniqueIds(m.snapshots,'Bewertungsdaten');
  // Legacy readers accepted unattached opening observations in portfolios without a journal.
  // A new high-precision opening must agree with its independently stored position.
  if(raw.version===3&&!m.journalEntries.length){
   for(const opening of m.openingPositions){
    const p=positionById.get(opening.positionId);
    if(opening.setupObservation&&opening.quantityExact!==p.quantityExact)
     throw Error('Bestandsnachweis und aktuelle Positionsmenge widersprechen sich.');
    if(quantityMath(p.wallet).scale>SCALE&&opening.quantityExact!==p.quantityExact&&
       [opening.quantityExact,p.quantityExact].some(value=>(value.split('.')[1]?.length??0)>18))
     throw Error('Backup: NEAR-Eröffnungsbestand und aktuelle Positionsmenge stimmen nicht überein.');
   }
  }
  if(raw.version===3&&m.journalEntries.length){
   const audit=ledgerQuantityAudit(m);
   if(!audit.ok)throw Error('Backup: Journal und aktuelle Positionsmengen stimmen nicht überein. Import abgebrochen.');
   restoreJournalCosts(m);
  }
  validateUnifiedBitcoinEconomics(m);validateKrakenWithdrawals(m);validateBitpandaWithdrawals(m);validateKrakenBitcoinBridges(m);validateKrakenEthereumBridges(m);validateKrakenSolanaBridges(m);
  if(raw.bookingPresentation!==undefined)m.bookingPresentation=validateBookingArchive(raw.bookingPresentation,m);
  if(archiveFormat)m.version=4;
  if(unifiedFormat)m.version=5;
  if(sourceFormat){m.version=6;m.csvSourceState=raw.csvSourceState;}
  if(raw.holdingObservations!==undefined){
   if(raw.version!==3)throw Error('Bestandsnachweise benötigen ein unterstütztes Datenformat.');
   m.holdingObservations=structuredClone(raw.holdingObservations);
  }
  if(Object.hasOwn(raw,'etfPlans'))m.etfPlans=structuredClone(raw.etfPlans);
  assertDataVersion(m);
  if(raw.csvTemplates!==undefined)m.csvTemplates=validateCSVTemplates(raw.csvTemplates,m);
  if(sourceFormat)m.csvSourceState=structuredClone(m.csvSourceState);
  applyRetainedCashEvidence(m);
  return m;
}
export function migratePortfolio(raw){
 const {data,skipped}=removeLegacyPortfolioTotals(decodedPortfolio(raw));
 const candidate=safeImport(data);
 const model=candidate.journalHistoryVersion===JOURNAL_HISTORY_VERSION?candidate:safeImport(migrateOpeningBalances(candidate));
 // Earlier native imports created nominal EUR balances using the default quote of zero.
 // Only fix positions created by the importer and still linked to their original account.
 if(model.csvSourceState){
  const positions=new Map(model.positions.map(p=>[p.id,p]));
  for(const binding of model.csvSourceState.bindings){
   if(binding.positionId!=='csv-pos-'+binding.key)continue;
   const p=positions.get(binding.positionId);
   if(p?.accountId===binding.accountId&&p.kind==='cash'&&p.currency==='EUR'&&
      p.managementSource==='transactions'&&!p.wallet?.enabled&&p.price===0&&p.priceExact==='0'){
    p.price=1;
    p.priceExact='1';
   }
  }
 }
 return {model,message:skippedTotalMessage(skipped,{empty:!model.positions.length&&!model.bookings.length})};
}
export function backup(model,{includeHistory=false,omitRetiredTotals=false}={}){assertDataVersion(model);if(model.csvTemplates!==undefined)validateCSVTemplates(model.csvTemplates,model);validateUnpricedUSDTransfers(model);validateKrakenMixedAllocations(model);validateKrakenFiatExchanges(model);validateFlatexNetSettlements(model);validateUnifiedBitcoinEconomics(model);validateKrakenWithdrawals(model);validateBitpandaWithdrawals(model);validateKrakenBitcoinBridges(model);validateKrakenEthereumBridges(model);validateKrakenSolanaBridges(model);if(model.bookingPresentation!==undefined)validateBookingArchive(model.bookingPresentation,model);const copy=structuredClone(model);for(const p of copy.positions){if(p.currency!=='EUR')Object.assign(p,normalizePositionFX(p,{legacy:true}));}if(!includeHistory)delete copy.walletHistory;else if(copy.walletHistory){copy.walletHistory=validateWalletHistory(copy.walletHistory);validateCosmosHistoryPositions(copy.walletHistory,copy.positions);}rebuildAssets(copy);copy.settings={...defaultSettings(),allocationPlan:validateAllocationPlan(model.settings?.allocationPlan)};if(omitRetiredTotals)omitLegacyPortfolioTotals(copy);return JSON.stringify(storedPortfolio(copy),null,2);}
export function storedPortfolioError(data,cause){
 // Only classify rejected records. A newer revision alone says nothing about the format.
 if(Number.isSafeInteger(data?.version)&&data.version>OBSERVATION_DATA_VERSION&&data.version!==ETF_DATA_VERSION){
  const error=Error(`Datenversion ${data.version} benötigt eine neuere FolioLab-Version. Bitte FolioLab aktualisieren und diesen Tab neu laden.`);
  return Object.assign(error,{code:'newer-portfolio-version'});
 }
 return cause;
}
/** Daten niemals stillschweigend durch ein leeres Portfolio ersetzen, wenn der Speicher fehlerhaft ist. */
const observedStorage=new WeakMap();
export function load(storage=globalThis.localStorage){
  const raw=storage.getItem(STORE_KEY);
  if(!raw){observedStorage.set(storage,null);return blankModel();}
  const parsed=JSON.parse(raw);
  if(parsed?.version===ETF_DATA_VERSION)throw Error('Der geschützte ETF-Plan benötigt IndexedDB.');
  // Before a v1 -> v2 migration preserve exactly the original bytes for local recovery.
  if(parsed?.version===1||parsed?.version===2){const key=STORE_KEY+'-premigration-v'+parsed.version;if(!storage.getItem(key))storage.setItem(key,raw);}
  let result;
  try{result=migratePortfolio(parsed).model;}
  catch(error){throw storedPortfolioError(parsed,error);}
  if(parsed.journalHistoryVersion!==JOURNAL_HISTORY_VERSION){
   const key=STORE_KEY+'-pre-journal-history';
   if(storage.getItem(key)===null)storage.setItem(key,raw);
  }
  const input=parsed.settings||{},settings=defaultSettings();
  for(const k of Object.keys(settings))if(Object.hasOwn(input,k))settings[k]=input[k];
  if(settings.solanaRpc==='https://api.mainnet-beta.solana.com')settings.solanaRpc='https://solana-rpc.publicnode.com';
  result.settings=withoutRetiredSettings(refreshSettings(settings));
  observedStorage.set(storage,raw);
  return result;
}
export function persist(model,storage=globalThis.localStorage){
 if(model.version===ETF_DATA_VERSION||Object.hasOwn(model,'etfPlans'))throw Error('Der geschützte ETF-Plan benötigt IndexedDB.');
 // A pre-existing legacy tab may not overwrite a superseded localStorage copy
 // once another tab has activated transactional IndexedDB.
 if(storage.getItem('foliolab-open-storage-mode')==='idb-v1')
  throw Error('IndexedDB ist in einem anderen Tab aktiv. Bitte FolioLab neu laden.');
 assertDataVersion(model);validateUnpricedUSDTransfers(model);validateKrakenMixedAllocations(model);validateKrakenFiatExchanges(model);validateFlatexNetSettlements(model);validateUnifiedBitcoinEconomics(model);validateKrakenWithdrawals(model);validateBitpandaWithdrawals(model);validateKrakenBitcoinBridges(model);validateKrakenEthereumBridges(model);validateKrakenSolanaBridges(model);
 if(model.bookingPresentation!==undefined)validateBookingArchive(model.bookingPresentation,model);
 const current=storage.getItem(STORE_KEY);
 if(observedStorage.has(storage)&&current!==observedStorage.get(storage))throw Error('Portfolio wurde in einem anderen Tab geändert. Bitte diesen Tab neu laden und Änderungen erneut vornehmen.');
 rebuildAssets(model);
 validateAllocationPlan(model.settings?.allocationPlan);
 validateCosmosHistoryPositions(model.walletHistory,model.positions);
 const serialized=JSON.stringify({...storedPortfolio(model),positions:model.positions.map(p=>({...p,...normalizePositionFX(p,{legacy:true})})),settings:withoutRetiredSettings(refreshSettings(model.settings)),...(model.walletHistory?{walletHistory:validateWalletHistory(model.walletHistory)}:{})});
 storage.setItem(STORE_KEY,serialized);
 observedStorage.set(storage,serialized);
}
// Cache formatting objects only, never amounts; bound the currency-key set.
const moneyFormatters=new Map([['EUR',euroFormatter]]),quantityFormatter=new Intl.NumberFormat('de-AT',{maximumFractionDigits:8}),tinyQuantityFormatter=new Intl.NumberFormat('de-AT',{notation:'scientific',maximumSignificantDigits:8});
export const money=(n,c='EUR')=>{let formatter=moneyFormatters.get(c);if(!formatter){formatter=new Intl.NumberFormat('de-AT',{style:'currency',currency:c,maximumFractionDigits:2});if(typeof c==='string'&&c.length===3&&moneyFormatters.size<16)moneyFormatters.set(c,formatter);}return Number.isFinite(n)?formatter.format(n):'Nicht bewertet';};
export const quant=n=>{const value=Number(n);return Number.isFinite(value)&&value!==0&&Math.abs(value)<1e-8?tinyQuantityFormatter.format(n):quantityFormatter.format(n);};
export function escapeHTML(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}

/** Called under the existing legacy Web Lock; preserve every financial field. */
export function retireLegacyProviderCredentials(storage=globalThis.localStorage){
 const raw=storage.getItem(STORE_KEY);if(raw===null)return false;
 const parsed=JSON.parse(raw);
 if(!retiredSettingsPresent(parsed.settings))return false;
 try{safeImport(parsed);}
 catch(error){throw storedPortfolioError(parsed,error);}
 const cleaned=JSON.stringify({...parsed,settings:withoutRetiredSettings(parsed.settings)});
 if(storage.getItem(STORE_KEY)!==raw)throw Error('Datenstand in einem anderen Tab geändert. Bitte neu laden.');
 storage.setItem(STORE_KEY,cleaned);observedStorage.set(storage,cleaned);return true;
}
