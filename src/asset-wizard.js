import {belowActiveMinimum} from './position-search.js';
import {canOpenModal,modalOpener,openModal} from './modal.js';
import {escapeHTML,number,safeNumber,POSITION_CURRENCIES as currencies} from './model.js';
import {cryptoChoices,loadTopCrypto,loadAllCrypto,loadFundCatalog,loadFundCatalogPersistent,searchFundCatalog} from './instrument-catalog.js';
import {loadSecurityDirectories,searchSecurityDirectories} from './security-catalog.js';
import {buildAssetWizardDraft,onboardingAccountFits,resolveOnboardingAccount} from './asset-wizard-core.js';
import {depotQualifier} from './setup-holdings.js';
import {OPENING_BOUNDARIES} from './transactions.js';
import {createDialogDiscardGuard} from './dialog-discard.js';
import {economicFormGuidance} from './economic-form-ui.js';
import {providerExact,providerSuggestions,suggestedAccountForProvider} from './onboarding-suggestions.js';
const e=escapeHTML;
const securities=['etf','stock','fund'];
const categories=[['securities','Wertpapiere'],['cash','Guthaben'],['crypto','Krypto'],['other','Sonstiges']];
const categoryFor=kind=>securities.includes(kind)?'securities':kind;
export function securityHitKind(hit){
 if(securities.includes(hit.kind))return hit.kind;
 const type=String(hit.securityType||hit.type||'').trim().toLowerCase();
 if(type==='etf'||type==='exchange traded fund')return 'etf';
 if(['common stock','preferred stock','equity','stock'].includes(type))return 'stock';
 if(['mutual fund','open-end fund','closed-end fund','fund'].includes(type))return 'fund';
 return '';
}
const kinds=[['etf','ETF'],['stock','Aktie'],['fund','Fonds'],['crypto','Kryptowährung'],['cash','Guthaben'],['other','Sonstiges']];
const providerKinds=[['broker','Broker'],['bank','Bank'],['wallet','Wallet-Anbieter'],['other','Sonstiges']];
const accountKinds=[['securities','Wertpapierdepot'],['checking','Giro- oder Verrechnungskonto'],['savings','Tagesgeld oder Festgeld'],['exchange','Kryptobörsenkonto'],['wallet','Kryptowallet'],['other','Sonstiges']];
const walletChains=[['btc','Bitcoin'],['btc-hd','Bitcoin HD (xpub / ypub / zpub)'],['xrp','XRP Ledger'],['xrp-token','XRP Token'],['evm','EVM Coin'],['erc20','ERC-20 Token'],['sol','Solana'],['spl','SPL Token'],['sol-stake','Solana Staking'],['sonic-stake','Sonic Staking'],['cosmos','Cosmos'],['cosmos-stake','Cosmos Staking'],['cosmos-unbonding','Cosmos Unbonding'],['hedera','Hedera'],['near','NEAR'],['near-locked','NEAR Locked']];
const roleChoices=[['standard','Normal'],['collateral','Sicherheit / Collateral'],['liquid-staking','Liquid Staking'],['vault','Vault'],['liquidity-pool','Liquidity Pool'],['lending','Lending'],['borrowed','Geliehene Assets / Verbindlichkeit'],['wrapped','Wrapped Token']];
const valuationChoices=[['included','Im Vermögen anrechnen'],['excluded','Nicht anrechnen (bereits anders erfasst)'],['liability','Als Verbindlichkeit abziehen']];
const today=()=>new Date().toISOString().slice(0,10);
const opts=(items,selected,placeholder='Bitte wählen')=>'<option value="">'+e(placeholder)+'</option>'+items.map(([id,label])=>'<option value="'+e(id)+'"'+(selected===id?' selected':'')+'>'+e(label)+'</option>').join('');
const input=(id,label,value='',attrs='')=>'<label class="field"><span>'+e(label)+'</span><input id="'+id+'" value="'+e(value)+'" '+attrs+'></label>';
const defaultAcc=kind=>kind==='crypto'?['Kryptowallet','wallet']:kind==='cash'?['Guthabenkonto','savings']:kind==='other'?['Konto','other']:['Wertpapierdepot','securities'];
const defaultProviderType=kind=>kind==='crypto'?'wallet':kind==='cash'?'bank':kind==='other'?'other':'broker';
const fresh=()=>({searchMode:'local',category:'securities',kind:'etf',manual:false,accountOpen:false,booking:false,query:'',name:'',symbol:'',isin:'',coinId:'',currency:'EUR',exchange:'',mic:'',eodhdSymbol:'',fmpSymbol:'',
 providerId:'',accountId:'',providerName:'',providerType:'broker',accountName:'Wertpapierdepot',accountType:'securities',accountCurrency:'EUR',
 mode:'opening',quantity:'',date:today(),openingBoundary:'start',openingTime:'',openingMarketValueEUR:'',cashPositionId:'',sourceCashPositionId:'',currentPrice:'',unitPrice:'',feeEUR:'',fxRate:'',advancedOpen:false,economicOpen:false,walletOpen:false,notes:'',costBasisEUR:'',economicRole:'standard',valuationMode:'included',representedByPositionId:'',walletEnabled:false,walletChain:'btc',walletAddress:'',walletContract:'',walletDecimals:'18',walletChainId:'1',walletHdType:'auto',results:[],status:'',busy:false,saved:false});
/**
 * Native modal wizard. Provider/account drafts remain transient until final,
 * atomic model validation and one onCommit call.
 */
export function createAssetWizard(dialog,{getModel,onCommit,lookupListings,lookupPublic,onWalletImport,onCatalog,onExistingPosition}){
 let manualHoldings,accountChanged=false;
 let state=fresh(),sequence=0,leaders=[],allCoins=[],funds=loadFundCatalog(),directories=[],cryptoLoading=false,coinFullLoading=false,dirty=false,categoryDrafts=new Map();
 const guard=createDialogDiscardGuard(dialog,{
  isDirty:()=>(dirty||accountChanged)&&!state.saved,
  isBusy:()=>state.busy&&!state.saved,
  onClose:()=>{sequence++;}
 });
 const markDirty=event=>{
  if(event.target.id==='wizardAccount')accountChanged=true;
  else if(event.target.matches('input:not(#wizardQuery),select:not(#wizardCategory),textarea'))dirty=true;
 };
 dialog.addEventListener('input',markDirty);
 dialog.addEventListener('change',markDirty);
 const $=id=>dialog.querySelector('#'+id);
 const saveLabel=()=>{
  if(state.booking)return 'Position & Buchung speichern';
  if(state.category!=='securities'&&state.kind!=='cash')return 'Position speichern';
  if(state.mode==='buy')return 'Kauf buchen';
  if(number(state.quantity)>0){
   if(state.kind==='cash')return state.sourceCashPositionId?'Umbuchung buchen':'Einzahlung buchen';
   return 'Einlieferung buchen';
  }
  return 'Position speichern';
 };
 const chosenAccount=()=>getModel().accounts.find(a=>a.id===state.accountId&&a.providerId===state.providerId);
 const fits=account=>onboardingAccountFits(account,state.category==='securities'?'etf':state.kind,
  state.kind==='crypto'&&state.walletEnabled,state.kind==='cash'&&state.cashCurrencyEdited?state.currency:'');
 const beforeTransition=action=>{
  dialog.addEventListener('close',action,{once:true});
  if(!guard.requestClose())dialog.removeEventListener('close',action);
 };
 const updateValue=(key,val)=>{state[key]=val;if(key!=='name')state.instrumentEdited=true;};
 const shell=(fields,title)=>{
  dialog.innerHTML='<div class="wizard-shell dialog-shell"><div class="dialog-head"><div><h2 id="wizardTitle" tabindex="-1">'+e(title)+'</h2></div><button type="button" id="wizardClose" class="icon-close" data-dialog-close aria-label="Schließen">×</button></div>'+
  
  '<div id="wizardFields" class="dialog-body">'+fields+'</div><div class="wizard-feedback" id="wizardError" role="alert" aria-live="polite"></div>'+
   '<div class="dialog-footer"><button class="btn light" type="button" id="wizardPrev" data-dialog-close>Abbrechen</button><button class="btn primary" type="button" id="wizardNext"'+(state.saved?' hidden':'')+'>'+saveLabel()+'</button></div></div>';
  $('wizardNext')?.addEventListener('click',advance);
   
 };
 const resultsMarkup=()=>{
  const query=state.query.trim(),list=state.results||[];
  if(!query&&(state.kind!=='crypto'||state.picked))return '';
   if(state.kind!=='crypto'&&query.length<2)return '<p class="small-help">Bitte mindestens zwei Zeichen eingeben.</p>';
  return (state.status?'<div class="wizard-search-status" role="status">'+e(state.status)+'</div>':'')+
   (list.length?'<div class="wizard-matches">'+list.map((x,i)=>'<button type="button" data-wizard-pick="'+i+'" class="result-item"><span><strong>'+e(x.name)+'</strong><small>'+
    e([x.kind==='crypto'?'Krypto':x.kind==='stock'?'Aktie':x.kind==='fund'?'Fonds':x.kind==='etf'?'ETF':'Anlageklasse offen',x.isin,x.symbol,x.kind==='crypto'?x.id:''].filter(Boolean).join(' · '))+
    '</small></span><small>'+e([x.rank?'#'+x.rank:'',x.exchange,x.mic,x.currency,x.source].filter(Boolean).join(' · '))+'</small></button>').join('')+'</div>':
    '<p class="small-help">'+(state.kind!=='crypto'&&!directories.length&&!funds?'Kein lokaler Katalog vorhanden. Online suchen oder manuell erfassen.':'Keine Treffer. Online suchen oder manuell erfassen.')+'</p>');
 };
 const updateResults=()=>{
  const q=state.query.trim();
  if(state.kind==='crypto'){
   state.results=cryptoChoices(q,{leaders,all:allCoins,limit:100});
   state.status=leaders.length?(!q?'CoinGecko · Top '+leaders.length+' nach Marktkapitalisierung (Live-Katalog, nur Metadaten)':
    'CoinGecko · Top '+leaders.length+(allCoins.length?' + '+allCoins.length+' weitere Coin-IDs':' · vollständiger Katalog wird bei Suche geladen')):
    (cryptoLoading?'CoinGecko Top 100 werden abgerufen …':'Offline-Auswahl · vollständige Liste vorübergehend nicht verfügbar');
  }else if(q.length>=2){
   // Only explicitly imported catalogs are searchable: never mix in the
   // former four hard-coded ETF suggestions.
   const kindFiles=[...securities,'other'].map(kind=>searchSecurityDirectories(q,kind,directories,100));
   const kindFunds=securities.map(kind=>searchFundCatalog(q,kind,funds,100));
   const combine=lists=>({results:lists.flatMap(list=>list.results),total:lists.reduce((total,list)=>total+list.total,0)});
   const matching=combine(kindFunds),catalogMatches=combine(kindFiles);
   const identified=new Set(),unique=[];
   for(const item of [...catalogMatches.results,...matching.results]){
    const key=[item.kind,item.isin||item.symbol,item.symbol,item.mic||item.exchange,item.currency].join('|');
    if(identified.has(key))continue;
    identified.add(key);unique.push(item);
   }
   state.results=unique.slice(0,100);
   const sources=[];
   if(directories.length)sources.push('Wertpapier-CSV/TXT: '+catalogMatches.total+' Treffer');
   if(funds)sources.push('Fonds-CSV: '+matching.total+' Treffer');
   const venues=new Set(unique.filter(item=>item.isin===q.toUpperCase()&&item.currency&&(item.mic||item.exchange)).map(item=>[item.mic||item.exchange,item.currency].join('|')));
   if(venues.size>1)sources.push('Mehrere Notierungen zur ISIN. Handelsplatz und Kurswährung auswählen.');
   state.status=(sources.length?sources.join(' · '):'')+
    (catalogMatches.total+matching.total>100?' · erste 100 Treffer – Suche präzisieren':'');
  }else{state.results=[];state.status='';}
  if($('wizardMatches'))$('wizardMatches').innerHTML=resultsMarkup();
  if($('wizardCatalogLink'))$('wizardCatalogLink').hidden=Boolean(state.results?.length);
 };
 const loadCoins=({all=false}={})=>{
  if(state.kind!=='crypto')return;
  const apiKey=getModel()?.settings?.coinGeckoKey||'';
  if(!leaders.length&&!cryptoLoading){
   cryptoLoading=true;
   loadTopCrypto({key:apiKey}).then(items=>{leaders=items;}).catch(error=>{
    if(state.kind==='crypto'){state.status='CoinGecko nicht erreichbar: '+String(error.message).slice(0,90)+'. Offline-Suche weiterhin möglich.';}
   }).finally(()=>{cryptoLoading=false;if(dialog.open&&state.kind==='crypto')updateResults();});
  }
  if(all&&!allCoins.length&&!coinFullLoading){
   coinFullLoading=true;
   loadAllCrypto({key:apiKey}).then(items=>{allCoins=items;}).catch(()=>{}).finally(()=>{
    coinFullLoading=false;if(dialog.open&&state.kind==='crypto')updateResults();
   });
  }
 };
 const simpleCashSetup=()=>state.kind==='cash'&&state.accountId==='__new__'&&['savings','checking'].includes(state.accountType);
 const renderOne=()=>{
  const cash=state.kind==='cash',singleName=simpleCashSetup();
  const crypto=state.kind==='crypto',security=state.category==='securities';
  const m=getModel(),provider=m.providers.find(p=>p.id===state.providerId),account=chosenAccount();
  const compatible=account&&fits(account),unresolved=state.contextInvalid||account&&!compatible;
  const providerChoices=[...m.providers.map(x=>[x.id,x.name]),['__new__','+ Neuen Anbieter anlegen']];
  const accountLabel=a=>a.name+(security?depotQualifier(m,a):'');
  const accountChoices=m.accounts.filter(a=>fits(a)||a.id===state.accountId)
   .sort((a,b)=>Number(b.providerId===state.providerId)-Number(a.providerId===state.providerId))
   .map(a=>[a.id,[m.providers.find(p=>p.id===a.providerId)?.name,accountLabel(a),a.currency].filter(Boolean).join(' · ')]);
  const accountSummary=compatible?[provider?.name,accountLabel(account),account.currency].filter(Boolean).join(' · '):'Konto oder Depot auswählen';
  const newAccount=state.accountId==='__new__',newProvider=state.providerId==='__new__';
  const showStorage=state.accountOpen||!compatible;
  const existingCash=cash&&compatible?m.positions.find(p=>p.kind==='cash'&&p.accountId===account.id&&p.currency===state.currency&&!p.wallet?.enabled):null;
  let storage='<section class="wizard-group"><h3>Verwahrort</h3>'+
   (unresolved?'<p role="status" class="small-help">Der gewählte Verwahrort ist ungeklärt'+(account?' ('+e(account.name)+')':'')+'. Bitte das passende Konto bewusst auswählen.</p>':'')+
   (compatible?'<div class="toolbar-buttons"><span>'+e(accountSummary)+'</span><button type="button" class="btn outline" id="wizardStorageEdit" aria-expanded="'+showStorage+'">Bearbeiten</button></div>':'');
  if(showStorage){
   storage+='<label class="field"><span>Vorhandenes Konto oder Depot</span><select id="wizardAccount">'+opts(accountChoices,account?.id)+'</select></label>'+
    '<label class="field"><span>Anbieter für ein neues Konto</span><select id="wizardProvider">'+opts(providerChoices,state.providerId)+'</select></label>';
   if(provider)storage+='<button type="button" class="btn outline" id="wizardNewAccount">+ Neues Konto bei '+e(provider.name)+'</button>';
   if(newProvider)storage+='<div class="wizard-inline-new">'+input('wizardProviderName','Name des Anbieters',state.providerName,'maxlength="80" autocomplete="off" list="wizardProviderNames"')+
    '<datalist id="wizardProviderNames">'+providerSuggestions('',100).map(p=>'<option value="'+e(p.name)+'"></option>').join('')+'</datalist>'+
    '<label class="field"><span>Typ des Anbieters</span><select id="wizardProviderType">'+opts(providerKinds,state.providerType)+'</select></label></div>';
   if(newAccount)storage+='<div class="wizard-inline-new">'+input('wizardAccountName','Kontoname',state.accountName,'maxlength="100"')+
    '<label class="field"><span>Kontotyp</span><select id="wizardAccountType">'+opts(accountKinds,state.accountType)+'</select></label>'+
    (!singleName?'<label class="field"><span>Kontowährung</span><select id="wizardAccountCurrency">'+opts(currencies.map(x=>[x,x]),state.accountCurrency)+'</select></label>':'')+
    (state.accountType==='savings'?'<label class="checkbox-line"><input id="wizardFixedTerm" type="checkbox"'+(state.fixedTerm?' checked':'')+'> Festgeld</label>'+
     (state.fixedTerm?'<div class="field-row">'+input('wizardTermStart','Laufzeitbeginn (optional)',state.termStart,'type="date"')+
      input('wizardMaturityDate','Fälligkeit (optional, leer = unbekannt)',state.maturityDate,'type="date"')+'</div>':''):'')+'</div>'+
    '<p class="small-help">Beim Speichern entstehen '+(newProvider?'der Anbieter, das Konto':'das Konto')+' und die Position'+(state.booking?' mit Buchung':'')+'.</p>';
  }
  if(existingCash&&onExistingPosition)storage+='<p class="small-help">Für dieses Konto gibt es bereits ein Guthaben in '+e(state.currency)+'.</p>'+
   '<button type="button" class="btn outline" id="wizardExistingCash">Buchung zum vorhandenen Guthaben</button>';
  storage+='</section>';
  const buy=state.mode==='buy';
  const cashChoices=m.positions.filter(p=>p.kind==='cash'&&[state.currency,'EUR'].includes(p.currency))
   .map(p=>[p.id,[m.accounts.find(a=>a.id===p.accountId)?.name,p.name,p.currency].filter(Boolean).join(' · ')]);
  const fundingChoices=cashChoices.filter(([id])=>m.positions.find(p=>p.id===id).currency===state.currency);
  const invalidCashSource=state.sourceCashPositionId&&!fundingChoices.some(([id])=>id===state.sourceCashPositionId);
  if(invalidCashSource)fundingChoices.unshift([state.sourceCashPositionId,'Bisherige Quelle passt nicht zur Währung']);
  const modes=state.booking?(cash?[['deposit','Einzahlung']]:[['buy','Kauf'],['deliver_in','Eröffnungsbestand (Einlieferung)']]):
   security?[['opening','Einlieferung'],['buy','Kauf']]:[['opening','Anfangsbestand erfassen'],['buy','Kauf erfassen']];
  const holdings='<section class="wizard-group"><h3>'+(security||cash?'Buchung':'Bestand erfassen')+'</h3>'+
    (!state.booking&&!cash?'<fieldset class="wizard-mode"><legend>Art der Erfassung</legend>'+
     modes.map(([value,label])=>'<label><input type="radio" name="wizardMode" value="'+value+'"'+(state.mode===value?' checked':'')+'> '+label+'</label>').join('')+'</fieldset>':'')+
    '<div class="field-row">'+input('wizardQuantity',cash?'Betrag':'Stückzahl / Menge',state.quantity,'inputmode="decimal" required')+
    input('wizardDate',buy?'Kaufdatum':security||cash?'Buchungsdatum':'Stichtag',state.date,'type="date" required max="'+today()+'"')+'</div>'+
    (buy?'<div class="field-row">'+input('wizardUnitPrice','Kaufpreis je Stück'+(crypto?' (EUR)':state.currency?' ('+state.currency+')':''),state.unitPrice,'inputmode="decimal" required')+
      input('wizardFee','Gebühren in EUR (optional)',state.feeEUR,'inputmode="decimal"')+'</div>':'')+
    (buy&&cashChoices.length?'<label class="field"><span>Verrechnungskonto</span><select id="wizardPurchaseCash">'+opts(cashChoices,state.cashPositionId,'Verrechnung offen')+'</select></label>':'')+
    (cash&&state.mode!=='deposit'&&fundingChoices.length?'<label class="field"><span>Herkunft des Betrags</span><select id="wizardSourceCash">'+opts(fundingChoices,state.sourceCashPositionId,'Externe Einzahlung')+'</select></label>':'')+
    (!cash?input('wizardCurrentPrice',crypto?'Aktueller Kurs in EUR (optional)':'Aktueller Kurs (optional)',state.currentPrice,'inputmode="decimal"'):'')+
    (state.currency&&state.currency!=='EUR'&&!crypto?input('wizardFX','EUR je Einheit '+state.currency,state.fxRate,'inputmode="decimal"'+(buy||cash?' required':'')):'')+
    '<p class="small-help">'+(buy?'Kaufpreis und aktueller Marktpreis werden getrennt erfasst.':
     security?'Eine positive Menge wird als externe Einlieferung gebucht. Der Kurs ist kein Einstandspreis.':
     cash?(state.mode!=='deposit'&&fundingChoices.length?'Wähle eine externe Einzahlung oder ein Konto für die Umbuchung.':'Ein positiver Betrag wird als externe Einzahlung gebucht.'):
     'Der Anfangsbestand ist keine historische Kaufbuchung. Unbekannte Kaufpreise bleiben unbekannt.')+'</p></section>';
  const openingEvidence=buy||state.mode==='deposit'?'':'<section class="wizard-group"><h3>Eröffnungsnachweise</h3>'+
   '<label class="field"><span>Eröffnungsgrenze</span><select id="wizardOpeningBoundary">'+opts(OPENING_BOUNDARIES,state.openingBoundary).replace('<option value="">Bitte wählen</option>','')+'</select></label>'+
   (state.openingBoundary==='instant'?input('wizardOpeningTime','Belegter Zeitpunkt mit Zeitzone',state.openingTime,'required placeholder="2026-01-05T13:00+01:00"'):'')+
   (!cash?input('wizardOpeningMarket','Belegter Marktwert bei Eröffnung (EUR, optional)',state.openingMarketValueEUR,'inputmode="decimal"'):'')+'</section>';
  const linkedPositions=m.positions.map(p=>[p.id,p.name+(p.symbol?' · '+p.symbol:'')]);
  const advanced='<section class="wizard-group wizard-extra-group"><details class="advanced-apis wizard-extra" id="wizardAdvanced"'+(state.advancedOpen?' open':'')+'>'+
   '<summary>Weitere Angaben (optional)</summary>'+
   '<p class="small-help">Nur bei Bedarf ausfüllen. Diese Angaben können später bearbeitet werden.</p>'+
   (!buy&&!cash?input('wizardCostBasis','Bekannter Einstandswert gesamt (EUR)',state.costBasisEUR,'inputmode="decimal" placeholder="Unbekannt – leer lassen"'):'')+
   input('wizardNotes','Notiz',state.notes,'maxlength="300" placeholder="Optional"')+
   '<details class="advanced-apis wizard-extra-nested" id="wizardEconomic"'+(state.economicOpen?' open':'')+'>'+
    '<summary>Wirtschaftliche Zuordnung / DeFi</summary>'+
    '<p class="small-help">Für Sicherheiten, Staking, Wrapped Tokens oder Verbindlichkeiten. Verhindere Doppelzählungen durch bewusste Zuordnung.</p>'+
    '<label class="field"><span>Wirtschaftliche Funktion</span><select id="wizardEconomicRole">'+opts(roleChoices,state.economicRole).replace('<option value="">Bitte wählen</option>','')+'</select></label>'+
    '<label class="field"><span>In der Vermögenssumme</span><select id="wizardValuationMode">'+opts(valuationChoices,state.valuationMode).replace('<option value="">Bitte wählen</option>','')+'</select></label>'+
    '<label class="field"><span>Wird repräsentiert durch</span><select id="wizardRepresented" aria-describedby="wizardEconomicGuidance">'+opts(linkedPositions,state.representedByPositionId,'Keine Zuordnung')+'</select></label>'+
    '<p id="wizardEconomicGuidance" class="economic-guidance" role="status" aria-live="polite"></p></details>'+
   (crypto&&!state.booking?'<details class="advanced-apis wizard-extra-nested" id="wizardWalletAdvanced"'+(state.walletOpen?' open':'')+'>'+
    '<summary>Öffentliche Wallet verknüpfen</summary>'+
    '<p class="small-help">Hier kannst du eine Position manuell einer öffentlichen Adresse zuordnen. Keine privaten Schlüssel eingeben.</p>'+
    '<label class="checkbox-line"><input type="checkbox" id="wizardWalletEnabled"'+(state.walletEnabled?' checked':'')+'> Öffentliche Wallet für diese Position hinterlegen</label>'+
    '<div id="wizardWalletFields"'+(state.walletEnabled?'':' class="hidden"')+'>'+
     '<label class="field"><span>Netzwerk</span><select id="wizardWalletChain">'+opts(walletChains,state.walletChain).replace('<option value="">Bitte wählen</option>','')+'</select></label>'+
     input('wizardWalletAddress','Öffentliche Wallet-Adresse',state.walletAddress,'maxlength="180" autocomplete="off" spellcheck="false"')+
     '<div id="wizardWalletContractWrap">'+input('wizardWalletContract','Token-Contract, Mint oder Validator-ID',state.walletContract,'maxlength="120"')+'</div>'+
     '<div id="wizardWalletDecimalsWrap">'+input('wizardWalletDecimals','Token-Dezimalstellen',state.walletDecimals,'type="number" min="0" max="30" step="1"')+'</div>'+
     '<div id="wizardWalletChainIdWrap">'+input('wizardWalletChainId','EVM Chain-ID',state.walletChainId,'type="number" min="1" step="1"')+'</div>'+
     '<div id="wizardWalletHdWrap"><label class="field"><span>Bitcoin-HD-Adresstyp</span><select id="wizardWalletHdType">'+opts([['auto','Automatisch erkennen'],['p2wpkh','Native SegWit (bc1q)'],['p2sh-p2wpkh','Nested SegWit (3)'],['p2pkh','Legacy (1)']],state.walletHdType).replace('<option value="">Bitte wählen</option>','')+'</select></label></div>'+
    '</div></details>':'')+openingEvidence+'</details></section>';
  const search=security||crypto?'<label class="field"><span>'+(crypto?'Coin suchen':'Wertpapier suchen')+'</span><input type="search" id="wizardQuery" value="'+e(state.query)+'" autocomplete="off" maxlength="100" placeholder="'+(crypto?'Name oder Symbol':'Name, ISIN oder Ticker')+'"></label>':'';
  const actions=(security?'<button type="button" class="btn outline wizard-lookup" id="wizardExternalSearch">Online suchen</button>':'')+
   (crypto&&!state.booking&&onWalletImport?'<button type="button" class="btn outline" id="wizardScanWallet">Wallet scannen</button>':'');
  const results=security||crypto?'<div id="wizardMatches" role="region" aria-label="Suchergebnisse">'+resultsMarkup()+'</div>'+
   (security?'<div id="wizardCatalogLink"'+(state.results?.length?' hidden':'')+'><button type="button" class="link-button" id="wizardCatalogManage">Wertpapierkatalog verwalten</button></div>':''):'';
  const manual=state.manual||cash||state.category==='other';
  const observation=(security||cash)&&state.mode==='opening'&&!state.booking&&!state.contextInvalid&&
   manualHoldings?.(account,cash);
  const chooseDepot=manualHoldings&&security&&!account&&state.mode==='opening'&&m.accounts.some(a=>a.type==='securities');
  const chooseSavings=manualHoldings&&cash&&!account&&m.accounts.some(a=>a.type==='savings'&&a.currency==='EUR');
  const fields=(observation?'<section class="wizard-group"><button type="button" class="btn tonal" id="wizardHoldings">Bestand manuell ergänzen</button>'+
   '<p class="small-help">'+e(observation.hint)+(cash?' · Zum Stichtag, ohne Einzahlung oder Zinsbuchung.':' · Zum Stichtag, ohne Kauf oder Einlieferung.')+'</p></section>':
   chooseSavings?'<p class="small-help">Für einen Bestand ohne Buchung unten ein leeres EUR-Sparkonto auswählen.</p>':
   chooseDepot?'<p class="small-help">Für einen ETF-Bestand ohne Buchung unten das vorhandene Wertpapierdepot auswählen.</p>':'')+
   (state.booking?'<section class="wizard-group"><p class="small-help">Für diese Buchung wird zuerst eine Position benötigt. Position und Buchung werden gemeinsam gespeichert.</p><label class="field"><span>Buchungstyp</span><select id="wizardBookingType">'+opts(modes,state.mode,'Buchungstyp auswählen')+'</select></label></section>':'')+
   '<section class="wizard-group"><h3>'+(observation?(cash?'Einzahlung oder Umbuchung':'Einlieferung oder Kauf'):'Position')+'</h3>'+
   '<label class="field"><span>Kategorie</span><select id="wizardCategory">'+opts(categories,state.category).replace('<option value="">Bitte wählen</option>','')+'</select></label>'+search+
   (security||crypto?'<div class="toolbar-buttons wizard-search-actions">'+actions+
    '<button type="button" class="btn outline" id="wizardManual" aria-expanded="'+manual+'">'+(state.picked?'Bearbeiten':observation?'Stammdaten eingeben':'Manuell erfassen')+'</button></div>'+
    (state.picked?'<p class="wizard-picked-instrument">'+e([state.name,state.isin||state.symbol,state.currency].filter(Boolean).join(' · '))+'</p>':'')+results:'')+
   (manual?'<div class="wizard-manual">'+(security?'<label class="field"><span>Anlageklasse</span><select id="wizardKind">'+opts(kinds.filter(([kind])=>securities.includes(kind)),state.kind,'Anlageklasse wählen')+'</select></label>':'')+
   (!singleName&&!cash?'<div class="field-row">'+input('wizardName','Bezeichnung',state.name,'required maxlength="110"')+input('wizardSymbol','Ticker / Symbol',state.symbol,'maxlength="32"')+'</div>':'')+
   (crypto?input('wizardCoinId','CoinGecko-ID (optional)',state.coinId,'maxlength="110"'):
    security?input('wizardIsin','ISIN (optional)',state.isin,'maxlength="20"'):'')+
   (!crypto?'<label class="field"><span>'+(cash?'Währung des Guthabens':'Kurswährung')+'</span><select id="wizardCurrency">'+opts([...new Set([...currencies,state.currency].filter(Boolean))].map(x=>[x,x]),state.currency,'Währung wählen')+'</select></label>':'')+
   (security?'<details class="advanced-apis"><summary>Weitere Angaben zur Börsennotierung</summary>'+
    input('wizardExchange','Handelsplatz',state.exchange,'maxlength="60"')+input('wizardMic','Börsen-MIC',state.mic,'maxlength="8"')+
    input('wizardEodhd','EODHD-Börsenkürzel',state.eodhdSymbol,'maxlength="45"')+'</details>':'')+'</div>':'')+
   (state.picked&&security?'<p class="small-help">'+(state.isin?'ISIN '+e(state.isin)+'. ':'Keine ISIN im Treffer. Identität vor dem Speichern anhand der Unterlagen prüfen. ')+
    (state.unsupportedListingCurrency?'Die Kurswährung '+e(state.unsupportedListingCurrency)+' wird nicht unterstützt. Bitte eine andere Notierung prüfen. ':
     state.mic&&state.currency?'Handelsplatz '+e(state.mic)+'.':'Kursversorgung und Notierung bitte prüfen.')+'</p>':'')+
   '</section>'+storage+holdings+advanced;
  shell(fields,state.booking?'Position für Buchung hinzufügen':'Position hinzufügen');
  $('wizardHoldings')?.addEventListener('click',()=>{
   // The chosen account follows this transition. All other edits stay guarded.
   if(account)accountChanged=false;
   beforeTransition(observation.open);
  });
  $('wizardScanWallet')?.addEventListener('click',()=>{
   const accountId=chosenAccount()?.id||(state.contextInvalid?'':undefined);
   beforeTransition(()=>onWalletImport({accountId}));
  });
  $('wizardExistingCash')?.addEventListener('click',()=>beforeTransition(()=>onExistingPosition(existingCash.id)));
  $('wizardCatalogManage')?.addEventListener('click',()=>beforeTransition(onCatalog));
  $('wizardManual')?.addEventListener('click',()=>{state.manual=true;render();});
  $('wizardStorageEdit')?.addEventListener('click',()=>{state.accountOpen=!state.accountOpen;render();});
  $('wizardBookingType')?.addEventListener('change',event=>{state.mode=event.target.value;render();});
  const bind={wizardName:'name',wizardSymbol:'symbol',wizardIsin:'isin',wizardCoinId:'coinId',wizardExchange:'exchange',wizardMic:'mic',wizardEodhd:'eodhdSymbol'};
  Object.entries(bind).forEach(([id,key])=>$(id)?.addEventListener('input',x=>updateValue(key,x.target.value)));
  $('wizardCategory').addEventListener('change',event=>{
   const category=event.target.value,previous=state;
   categoryDrafts.set(state.category,{...state});
   state={...fresh(),kind:category==='securities'?'etf':category,mode:previous.booking?'':'opening',...categoryDrafts.get(category),category};
   for(const key of ['providerId','accountId','providerName','providerType','accountName','accountType','accountCurrency','accountEdited','fixedTerm','termStart','maturityDate','accountOpen','contextInvalid','booking'])state[key]=previous[key];
   if(state.accountId==='__new__'&&!state.accountEdited){
    [state.accountName,state.accountType]=defaultAcc(state.kind);
    if(state.providerId==='__new__')state.providerType=defaultProviderType(state.kind);
   }
   if(state.kind==='cash'&&!state.cashCurrencyEdited)state.currency=chosenAccount()?.currency||state.accountCurrency;
   sequence++;
   render({resetWalletDisclosure:true});
   updateResults();
  });
  $('wizardKind')?.addEventListener('change',event=>{state.kind=event.target.value;state.instrumentEdited=true;});
  $('wizardCurrency')?.addEventListener('change',event=>{
   state.currency=event.target.value;
   if(cash){state.cashCurrencyEdited=true;if(state.accountId==='__new__')state.accountCurrency=state.currency;}
   if(security)state.instrumentEdited=true;
   render();
  });
  $('wizardQuery')?.addEventListener('input',event=>{sequence++;state.searchMode='local';state.query=event.target.value;updateResults();if(crypto&&state.query.trim().length>=2)loadCoins({all:true});});
  $('wizardMatches')?.addEventListener('click',event=>{
   const button=event.target.closest('[data-wizard-pick]');if(!button)return;
   const item=state.results[Number(button.dataset.wizardPick)];if(!item)return;
   if(state.manual&&(state.instrumentEdited||[state.name,state.symbol,state.isin,state.coinId,state.exchange,state.mic,state.eodhdSymbol].some(Boolean))&&!confirm('Eingegebene Stammdaten durch diesen Treffer ersetzen?'))return;
   const currency=crypto?'EUR':currencies.includes(item.currency)?item.currency:'';
   if((state.currentPrice||state.unitPrice||state.fxRate)&&state.currency!==currency){
    error('Kurswährung weicht ab. Bitte vorhandene Preis- und Wechselkursangaben vor der Trefferübernahme prüfen.');
    return;
   }
   state.name=item.name;state.symbol=item.symbol||'';state.isin=item.isin||'';state.coinId=item.coinId||'';
   state.exchange=item.exchange||'';state.mic=item.mic||'';
   state.eodhdSymbol=item.eodhdSymbol||'';state.fmpSymbol=item.fmpSymbol||'';
   state.unsupportedListingCurrency=security&&!currency&&/^[A-Z]{3}$/.test(item.currency||'')?item.currency:'';
   if(state.unsupportedListingCurrency){
    for(const key of ['exchange','mic','eodhdSymbol','fmpSymbol'])state[key]='';
   }
   state.listingSource=security&&currency&&item.symbol&&(item.mic||item.exchange)?item.source:'';
   state.instrumentEdited=false;
   state.currency=currency;
   if(security)state.kind=securityHitKind(item);
   state.query='';state.results=[];state.status='';state.picked=true;state.manual=!state.kind||!currency||security&&!state.isin;
   dirty=true;sequence++;render({focusId:'wizardManual'});
  });
  $('wizardExternalSearch')?.addEventListener('click',externalSearch);
  $('wizardAdvanced')?.addEventListener('toggle',event=>{state.advancedOpen=event.target.open;});
  $('wizardEconomic')?.addEventListener('toggle',event=>{state.economicOpen=event.target.open;});
  $('wizardWalletAdvanced')?.addEventListener('toggle',event=>{state.walletOpen=event.target.open;});
  for(const [id,key] of Object.entries({wizardCostBasis:'costBasisEUR',wizardNotes:'notes',wizardEconomicRole:'economicRole',wizardValuationMode:'valuationMode',wizardRepresented:'representedByPositionId',wizardWalletAddress:'walletAddress',wizardWalletContract:'walletContract',wizardWalletDecimals:'walletDecimals',wizardWalletChainId:'walletChainId',wizardWalletHdType:'walletHdType'})){
   $(id)?.addEventListener('input',event=>state[key]=event.target.value);
   $(id)?.addEventListener('change',event=>state[key]=event.target.value);
  }
  const updateEconomicFields=()=>{
   const role=$('wizardEconomicRole'),mode=$('wizardValuationMode'),linked=$('wizardRepresented'),hint=$('wizardEconomicGuidance');
   if(!role||!mode||!linked||!hint)return;
   const related=getModel().positions.find(p=>p.id===linked.value);
   const guidance=economicFormGuidance(role.value,mode.value,linked.value,related?.valuationMode||'included');
   linked.required=guidance.targetRequired;
   linked.setAttribute('aria-required',String(guidance.targetRequired));
   role.setAttribute('aria-invalid',String(guidance.roleInvalid));
   hint.textContent=guidance.message;
   hint.classList.toggle('economic-guidance-warning',guidance.warning);
  };
  ['wizardEconomicRole','wizardValuationMode','wizardRepresented'].forEach(id=>$(id)?.addEventListener('change',updateEconomicFields));
  updateEconomicFields();
  const updateWalletFields=()=>{
   if(!$('wizardWalletChain'))return;
   const chain=$('wizardWalletChain').value;
   $('wizardWalletContractWrap').classList.toggle('hidden',!['erc20','spl','xrp-token','sol-stake','sonic-stake','cosmos-stake','cosmos-unbonding'].includes(chain));
   $('wizardWalletDecimalsWrap').classList.toggle('hidden',!['erc20','spl','xrp-token'].includes(chain));
   $('wizardWalletChainIdWrap').classList.toggle('hidden',!['evm','erc20'].includes(chain));
   $('wizardWalletHdWrap').classList.toggle('hidden',chain!=='btc-hd');
  };
  $('wizardWalletEnabled')?.addEventListener('change',event=>{state.walletEnabled=event.target.checked;render();});
  $('wizardWalletChain')?.addEventListener('change',event=>{state.walletChain=event.target.value;updateWalletFields();});
  updateWalletFields();
  $('wizardProvider')?.addEventListener('change',event=>{
   const id=event.target.value;
   if(id!==state.providerId)state.accountId='';
   state.providerId=id;
   if(id==='__new__'){state.accountId='__new__';state.contextInvalid=false;}
   render();
  });
  $('wizardNewAccount')?.addEventListener('click',()=>{
   state.accountId='__new__';state.contextInvalid=false;
   if(!state.accountEdited){
    [state.accountName,state.accountType]=state.category==='securities'?suggestedAccountForProvider(provider?.type):defaultAcc(state.kind);
    state.accountCurrency=state.kind==='cash'?state.currency:account?.currency||'EUR';
   }
   dirty=true;render({focusId:'wizardAccountName'});
  });
  $('wizardAccount')?.addEventListener('change',event=>{
   const selected=m.accounts.find(a=>a.id===event.target.value);
   state.accountId=selected?.id||'';state.providerId=selected?.providerId||'';state.contextInvalid=false;
   if(cash&&selected&&!state.cashCurrencyEdited)state.currency=selected.currency;
   render();
  });
  for(const [id,key] of Object.entries({wizardProviderName:'providerName',wizardProviderType:'providerType',wizardAccountName:'accountName',wizardAccountType:'accountType',wizardAccountCurrency:'accountCurrency',wizardTermStart:'termStart',wizardMaturityDate:'maturityDate'})){
   $(id)?.addEventListener('input',event=>{state[key]=event.target.value;if(id.startsWith('wizardAccount'))state.accountEdited=true;});
   $(id)?.addEventListener('change',event=>{state[key]=event.target.value;});
  }
  $('wizardProviderName')?.addEventListener('change',()=>{
   const exact=providerExact(state.providerName);
   if(exact){state.providerType=exact.type;$('wizardProviderType').value=exact.type;}
  });
  $('wizardFixedTerm')?.addEventListener('change',event=>{state.fixedTerm=event.target.checked;state.accountEdited=true;render();});
  $('wizardAccountType')?.addEventListener('change',()=>render());
  dialog.querySelectorAll('[name=wizardMode]').forEach(el=>el.addEventListener('change',()=>{state.mode=el.value;render();}));
  for(const [id,key] of Object.entries({wizardQuantity:'quantity',wizardDate:'date',wizardUnitPrice:'unitPrice',wizardFee:'feeEUR',wizardCurrentPrice:'currentPrice',wizardFX:'fxRate',wizardOpeningBoundary:'openingBoundary',wizardOpeningTime:'openingTime',wizardOpeningMarket:'openingMarketValueEUR',wizardPurchaseCash:'cashPositionId',wizardSourceCash:'sourceCashPositionId'})){
   $(id)?.addEventListener('input',event=>{
    state[key]=event.target.value;
    if(key==='quantity'||key==='sourceCashPositionId')$('wizardNext').textContent=saveLabel();
   });
  }

  $('wizardOpeningBoundary')?.addEventListener('change',()=>render());
  if(state.kind==='crypto'){updateResults();loadCoins();}
  // Re-renders preserve control focus in render(); do not focus an unrelated select.
 };
 const externalSearch=async()=>{
  const q=state.query.trim();
  if(q.length<2){error('Bitte mindestens zwei Zeichen eingeben.');return;}
  if(state.category!=='securities'){error('Externe Suche ist nur für Wertpapiere verfügbar. Kryptowährungen stehen im lokalen Katalog.');return;}
  const seq=++sequence;
  state.searchMode='online';
  state.status='Externe Metadatensuche läuft …';state.results=[];$('wizardMatches').innerHTML=resultsMarkup();
  try{
   let found=null;
   if(lookupPublic)found=await lookupPublic(q);
   if(!found?.length&&lookupListings)found=await lookupListings(q);
   if(!dialog.open||state.busy||state.saved||seq!==sequence||state.category!=='securities'||state.query.trim()!==q)return;
   state.results=(found||[]).filter(x=>x.name&&x.symbol||x.name&&x.figi).map(x=>({
    ...x,kind:securityHitKind(x),currency:x.currency||'',exchange:x.exchange||x.exchangeCode||'',
    mic:x.mic||'',isin:x.isin||'',symbol:x.symbol||x.ticker||''
   })).slice(0,30);
   state.status=state.results.length?'Externe Stammdaten – Identität und Handelsplatz vor Übernahme prüfen':'Keine überprüfbaren Treffer; manuell erfassen';
   $('wizardMatches').innerHTML=resultsMarkup();
   if($('wizardCatalogLink'))$('wizardCatalogLink').hidden=Boolean(state.results.length);
  }catch(ex){
   if(!dialog.open||state.busy||state.saved||seq!==sequence||state.category!=='securities')return;
   if($('wizardCatalogLink'))$('wizardCatalogLink').hidden=false;
   state.status='Suche nicht erreichbar: '+String(ex.message||ex).slice(0,140)+'. Manuelle Erfassung bleibt möglich.';
   $('wizardMatches').innerHTML=resultsMarkup();
  }
 };
 const renderSuccess=()=>{
  const title=state.booking?'Position & Buchung gespeichert':simpleCashSetup()?'Konto und Guthabenposition gespeichert':'Position gespeichert';
  shell('<div class="wizard-success"><p>'+e(state.savedObjects||title)+'</p><div class="toolbar-buttons">'+
   '<button id="wizardPortfolio" type="button" class="btn primary">Zum Portfolio</button></div></div>',title);
  $('wizardPrev').classList.add('hidden');
  $('wizardPortfolio').addEventListener('click',close);
  $('wizardPortfolio').focus();
 };
 const clearError=()=>{
  const target=$('wizardError');
  if(target){target.textContent='';target.classList.remove('visible');}
  dialog.querySelectorAll('.wizard-field-feedback').forEach(x=>x.remove());
  dialog.querySelectorAll('[aria-invalid="true"]').forEach(x=>{
   x.removeAttribute('aria-invalid');
   x.removeAttribute('aria-describedby');
  });
 };
 // Keep validation beside the related control, with a screenreader relationship.
 // On explicitly requested validation, focus the invalid control rather than opening
 // the software keyboard automatically on initial dialog display.
 const error=(message,fieldId='')=>{
  clearError();
  const messageText=String(message);
  const target=$('wizardError');
  if(target){target.textContent=messageText;target.classList.add('visible');}
  const field=fieldId?$(fieldId):null;
  if(field){
   for(let detail=field.closest('details');detail;detail=detail.parentElement.closest('details'))detail.open=true;
   if(field.matches('input,select,textarea'))field.setAttribute('aria-invalid','true');
   const label=field.closest('label.field');
   if(label){
    const hint=document.createElement('small');
    hint.className='wizard-field-feedback';
    hint.id=fieldId+'-feedback';
    hint.textContent=messageText;
    label.append(hint);
    field.setAttribute('aria-describedby',hint.id);
   }
   field.focus({preventScroll:true});
   field.scrollIntoView({block:'nearest'});
  }else if(target){
   target.tabIndex=-1;
   target.focus({preventScroll:true});
   target.scrollIntoView({block:'nearest'});
  }
 };
 dialog.addEventListener('input',ev=>{if(ev.target.getAttribute('aria-invalid')==='true')clearError();});
 dialog.addEventListener('change',ev=>{if(ev.target.getAttribute('aria-invalid')==='true')clearError();});
 const advance=async ()=>{
  if(state.busy||state.saved)return;
  if(state.booking&&!state.mode)return error('Bitte den Buchungstyp auswählen.','wizardBookingType');
  if(state.kind==='cash'){
   state.name=simpleCashSetup()?state.accountName.trim():state.currency+' Guthaben';
   state.symbol=state.currency;
   for(const key of ['isin','exchange','mic','eodhdSymbol','fmpSymbol'])state[key]='';
  }
  if(!state.name.trim()){
   if(!state.manual&&!simpleCashSetup()){state.manual=true;render();}
   return error(simpleCashSetup()?'Bitte das Konto benennen.':'Bitte eine Position auswählen oder benennen.',simpleCashSetup()?'wizardAccountName':'wizardName');
  }
  if(chosenAccount()&&state.kind==='cash'&&getModel().positions.some(p=>p.kind==='cash'&&p.accountId===state.accountId&&p.currency===state.currency))
   return error('Für dieses Konto gibt es bereits ein Guthaben. Bitte die vorhandene Position verwenden.','wizardExistingCash');
  if(!state.kind)return error('Bitte die Anlageklasse auswählen.','wizardKind');
  if(state.kind!=='crypto'&&!currencies.includes(state.currency))return error('Bitte eine unterstützte Währung auswählen.','wizardCurrency');
  if(securities.includes(state.kind)&&!state.isin&&!state.symbol)return error('Bitte ISIN oder Ticker angeben.','wizardSymbol');
  if(state.kind==='crypto'&&!state.symbol&&!state.coinId)return error('Bitte Symbol oder CoinGecko-ID angeben.','wizardSymbol');
  if(!state.providerId)return error('Bitte einen Anbieter oder ein vorhandenes Konto auswählen.','wizardAccount');
  if(state.providerId==='__new__'&&!state.providerName.trim())return error('Bitte den Anbieter benennen.','wizardProviderName');
  if(state.providerId==='__new__'&&!state.providerType)return error('Bitte den Anbietertyp auswählen.','wizardProviderType');
  if(!state.accountId||state.contextInvalid||state.accountId!=='__new__'&&!fits(chosenAccount()))return error('Bitte ein geeignetes Konto oder Depot auswählen.','wizardAccount');
  if(state.accountId==='__new__'&&!state.accountCurrency&&!simpleCashSetup())return error('Bitte die Kontowährung auswählen.','wizardAccountCurrency');
  if(state.accountId==='__new__'&&!state.accountName.trim())return error('Bitte das Konto benennen.','wizardAccountName');
  if(state.accountId==='__new__'&&!state.accountType)return error('Bitte den Kontotyp auswählen.','wizardAccountType');
  if(!$('wizardDate').checkValidity())return error('Bitte ein gültiges Datum bis heute auswählen.','wizardDate');
  if(!String(state.quantity).trim())return error('Bitte eine Stückzahl oder einen Betrag eingeben.','wizardQuantity');
  if(state.mode==='buy'&&!String(state.unitPrice).trim())return error('Bitte den Kaufpreis je Stück eingeben.','wizardUnitPrice');
  try{safeNumber(state.quantity,state.booking||state.mode==='buy'?0.000000000000000001:0);}
  catch{return error('Bitte eine gültige Menge oder einen gültigen Betrag eingeben.','wizardQuantity');}
  if(state.mode==='buy'){
   try{safeNumber(state.unitPrice,0.000000000000000001);}
   catch{return error('Der Kaufpreis je Stück muss größer als null sein.','wizardUnitPrice');}
  }
  if(state.kind==='cash'&&state.mode!=='deposit'&&state.sourceCashPositionId&&
   !getModel().positions.some(p=>p.id===state.sourceCashPositionId&&p.kind==='cash'&&p.currency===state.currency))
   return error('Die Guthabenquelle passt nicht zur gewählten Währung. Bitte die Herkunft bewusst auswählen.','wizardSourceCash');
  if(state.kind!=='crypto'&&state.currency!=='EUR'&&(state.mode==='buy'||state.kind==='cash'&&Number(state.quantity.replace(',','.'))>0)&&!String(state.fxRate).trim())return error('Bitte den Wechselkurs in EUR eingeben.','wizardFX');
  if(state.fxRate&&$('wizardFX')){
   try{safeNumber(state.fxRate,0.00000001,1000);}
   catch{return error('Bitte einen gültigen EUR-Wechselkurs eingeben.','wizardFX');}
  }
  if(state.openingBoundary==='instant'&&state.mode!=='buy'&&state.mode!=='deposit'&&!state.openingTime)return error('Bitte einen belegten Zeitpunkt mit Zeitzone eingeben.','wizardOpeningTime');
  if(state.valuationMode==='excluded'&&!state.representedByPositionId)return error('Bitte die bereits angerechnete Position auswählen.','wizardRepresented');
  if(state.valuationMode==='liability'&&state.economicRole!=='borrowed')return error('Für Verbindlichkeiten bitte die wirtschaftliche Funktion „Geliehene Assets / Verbindlichkeit“ auswählen.','wizardEconomicRole');
  clearError();
  state.busy=true;$('wizardFields').inert=true;$('wizardNext').disabled=true;$('wizardNext').textContent='Speichere …';
  try{
   const cashTerms=state.fixedTerm&&state.accountType==='savings'?{version:1,fixedTerm:true,status:'unknown',startDate:state.termStart||null,maturityDate:state.maturityDate||null,outcome:'unconfirmed'}:undefined;
   const output=buildAssetWizardDraft(getModel(),{...state,cashTerms,walletEnabled:state.kind==='crypto'&&state.walletEnabled});
   await onCommit(output);
   state.saved=true;state.busy=false;dirty=false;
   const objects=[state.providerId==='__new__'?'Anbieter':'',state.accountId==='__new__'?'Konto':'','Position',
    output.draft.bookings.some(tx=>tx.positionId===output.positionId||tx.targetPositionId===output.positionId)?'Buchung':''].filter(Boolean);
   const position=output.draft.positions.find(p=>p.id===output.positionId);
   state.savedObjects='Gespeichert: '+objects.join(' · ')+'.';
   if(belowActiveMinimum(position))state.savedObjects+=' Unter der Anzeigegrenze von '+
    (position.kind==='cash'?'0,01':'1,00')+' €. In „Alle Positionen“ sichtbar und im Gesamtwert enthalten.';
   renderSuccess();
  }catch(ex){state.busy=false;if(!state.saved)$('wizardFields').inert=false;error(ex.name==='QuotaExceededError'?'Browserspeicher voll. Letzte Änderung nicht gespeichert.':ex.message||String(ex));if(!state.saved){$('wizardNext').disabled=false;$('wizardNext').textContent=saveLabel();}}
 };
 const render=({resetWalletDisclosure=false,focusId=''}={})=>{
  if(!dialog.open||state.busy)return;
  if(state.saved)return renderSuccess();
  // A native details 'toggle' event can arrive after the following form re-render.
  // Read the actual expanded state synchronously before replacing the fields.
  const scroll=$('wizardFields')?.scrollTop||0;
  const active=dialog.contains(document.activeElement)?document.activeElement:null;
  const focusedId=active?.id||'';
  const focusedMode=active?.name==='wizardMode'?active.value:'';
  const advanced=$('wizardAdvanced'),economic=$('wizardEconomic'),wallet=$('wizardWalletAdvanced');
  if(advanced)state.advancedOpen=advanced.open;
  if(economic)state.economicOpen=economic.open;
  if(wallet&&!resetWalletDisclosure)state.walletOpen=wallet.open;
  renderOne();
  $('wizardFields').scrollTop=scroll;
  const matching=focusedMode?dialog.querySelector('[name="wizardMode"][value="'+focusedMode+'"]'):null;
  const target=(focusId?$(focusId):null)||matching||(focusedId?$(focusedId):null)||$('wizardTitle');
  target?.focus({preventScroll:true});
  if(target&&focusId)target.scrollIntoView({block:'nearest'});
 };
 const close=()=>guard.requestClose();
 return {open({accountId,kind,booking=false,type,manualHoldings:offer}={}){if(!canOpenModal(dialog)||dialog.open)return;
   const opener=modalOpener(),m=getModel(),explicit=m.accounts.find(a=>a.id===accountId);
   manualHoldings=offer;accountChanged=false;
   state=fresh();categoryDrafts=new Map();dirty=false;dialog.replaceChildren();funds=loadFundCatalog();sequence++;
   state.kind=kind||(['wallet','exchange'].includes(explicit?.type)?'crypto':['checking','savings'].includes(explicit?.type)?'cash':'etf');
   state.category=categoryFor(state.kind);state.booking=booking;state.mode=booking?type||'':'opening';
   [state.accountName,state.accountType]=defaultAcc(state.kind);state.providerType=defaultProviderType(state.kind);
   let preferred=resolveOnboardingAccount(m,{accountId,kind:state.kind});
   if(!explicit&&offer&&state.category==='securities'&&depotQualifier(m,preferred))preferred=null;
   state.contextInvalid=accountId!==undefined&&!preferred;
   state.providerId=preferred?.providerId||(!m.providers.length&&!state.contextInvalid?'__new__':'');
   state.accountId=preferred?.id||(state.providerId==='__new__'?'__new__':'');
   if(state.kind==='cash'&&preferred)state.currency=preferred.currency;
   renderOne();openModal(dialog,opener);
   void loadSecurityDirectories().then(list=>{
    directories=list;
    if(dialog.open&&!state.busy&&!state.saved&&state.category==='securities'&&state.searchMode==='local')updateResults();
   }).catch(()=>{});
   void loadFundCatalogPersistent().then(next=>{
    if(!next)return;
    funds=next;
    if(dialog.open&&!state.busy&&!state.saved&&state.category==='securities'&&state.searchMode==='local')updateResults();
   }).catch(()=>{});
 },close,getState:()=>({...state})};
}
