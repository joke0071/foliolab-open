import {ambiguousNumber} from './setup-images.js';
import {createPosition,safeImport,POSITION_CURRENCIES} from './model.js';
import {appendOnboardingAccount} from './asset-wizard-core.js';
import {providerExact} from './onboarding-suggestions.js';
import {captureOpenings,validCalendarDate,ledgerQuantityAudit} from './transactions.js';
import {localToday,normalizeCashTerms} from './cash-terms.js';
import {units,exact} from './decimal.js';
import {positionValuation,signedPositionValueExact} from './fx-state.js';
import {rebuildAssets} from './assets.js';

export const setupTypes={
 etf:['Flatex','broker','securities','ETF'],
 crypto:['Ledger','wallet','wallet','Token'],
 flex:['Klarna','bank','savings','Flexkonto'],
 fixed:['Klarna','bank','savings','Festgeld']
};
const norm=s=>String(s??'').trim().toLocaleLowerCase('de');
export function setupNumber(input){
 const raw=String(input??'').trim();
 // Accept unambiguous grouped amounts. Never strip a lone decimal separator.
 const value=/^\d{1,3}(\.\d{3})+,\d+$/.test(raw)?raw.replaceAll('.',''):
  /^\d{1,3}(,\d{3})+\.\d+$/.test(raw)?raw.replaceAll(',',''):raw;
 if(!/^\d+([.,]\d+)?$/.test(value)||units(value)<=0n)throw Error('Positive Zahl ohne Tausendertrennzeichen eingeben.');
 return exact(units(value));
}

// Include every loaded image, even if its positions were already covered
// by another screenshot. Never compare one account's total with another's.
export function depotEvidence(images,date){
 const groups=new Map(),conflicts=[];
 for(const {id,result} of images){
  if(!result?.totals?.length||date&&result.date&&result.date!==date)continue;
  const key=JSON.stringify([norm(result.account),result.date]);
  if(!groups.has(key))groups.set(key,[]);
  const entries=groups.get(key);
  for(const raw of result.totals){
   let amount=null;
   try{if(!ambiguousNumber(raw))amount=setupNumber(raw);}catch{}
   entries.push({id,raw,amount});
  }
 }
 for(const entries of groups.values()){
  if(entries.some(x=>!x.amount||x.amount!==entries[0].amount))conflicts.push(...entries);
 }
 const single=groups.size===1&&!conflicts.length;
 return {conflicts,suggested:single?[...groups.values()][0][0].raw:''};
}

// Missing identifiers are not evidence for two different holdings.
function sameFund(a,b){
 const id=row=>norm(row.isin);
 const name=row=>norm(row.name).replace(/\bisin\b/g,'').replace(/[^\p{L}\p{N}]/gu,'');
 return id(a)&&id(b)?id(a)===id(b):name(a)===name(b);
}
export function possibleOverlap(a,b){
 if(a.type!==b.type)return false;
 if(a.type==='etf'&&!sameFund(a,b))return false;
 if(a.type==='crypto'&&norm(a.symbol)!==norm(b.symbol))return false;
 try{return setupNumber(a.quantity)===setupNumber(b.quantity);}catch{return false;}
}

function checkISIN(code){
 if(!/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(code))return false;
 const digits=code.replace(/[A-Z]/g,c=>String(parseInt(c,36)));
 return [...digits].reverse().reduce((sum,x,i)=>{
  const n=Number(x)*(i%2+1);
  return sum+n-(n>9?9:0);
 },0)%10===0;
}

export const reportedValue=row=>row.reportedCurrency?row.reported+' '+row.reportedCurrency:row.reported;

export const hasHoldingsHistory=m=>Boolean(m.positions.length||m.bookings.length||m.journalEntries.length||
 m.openingPositions.length||m.externalCashFlows.length||m.snapshots.length);

// Restored accounts and providers can have identical display names. Keep
// the local order for presentation only. A selection always binds the ID.
export function holdingMatches(model,providerName,accountName){
 const known=providerExact(providerName);
 const providers=model.providers.filter(p=>norm(p.name)===norm(providerName)||known&&known===providerExact(p.name));
 const accounts=model.accounts.filter(a=>norm(a.name)===norm(accountName)&&providers.some(p=>p.id===a.providerId));
 return {providers,accounts,ambiguous:providers.length>1||accounts.length>1};
}
export function depotQualifier(model,account){
 if(account?.type!=='securities')return '';
 const provider=model.providers.find(p=>p.id===account.providerId);
 if(!provider)return '';
 const {providers,accounts}=holdingMatches(model,provider.name,account.name);
 const peers=accounts.filter(a=>a.providerId===provider.id&&a.type==='securities');
 const ordinal=(list,id,label)=>list.length>1?' · '+label+' '+(list.findIndex(x=>x.id===id)+1)+' von '+list.length:'';
 return ordinal(providers,provider.id,'Anbieter')+ordinal(peers,account.id,'Depot');
}

// The existing journal, cash flows, imported statements and prior history are never rewritten.
export function prepareHoldings(source,input,selectedAccounts=[]){
 if(hasHoldingsHistory(source))throw Error('Es gibt bereits Bestände oder eine Historie. Vorhandene Daten bleiben erhalten.');
 return planHoldings(source,input,null,selectedAccounts);
}

// A single existing EUR savings account can receive its first observation.
// Never infer a fixed term from an account name, a date or a matching amount.
export function savingsObservationType(model,account){
 if(account?.type!=='savings'||account.currency!=='EUR'||model.positions.some(p=>p.accountId===account.id)||
    model.journalEntries.some(j=>j.postings.some(p=>p.accountId===account.id)))return;
 const provider=model.providers.find(p=>p.id===account.providerId);
 if(!provider||model.accounts.some(a=>a.id!==account.id&&norm(a.name)===norm(account.name)&&
    model.providers.some(p=>p.id===a.providerId&&norm(p.name)===norm(provider.name))))return;
 const terms=account.cashTerms;
 if(terms?.fixedTerm)return terms.outcome==='unconfirmed'?'fixed':undefined;
 if(terms?.status!=='bound')return 'flex';
}

export function supplementTermDates(terms,row,date){
 const result={...terms};
 for(const field of ['startDate','maturityDate']){
  if(terms[field]&&row[field]&&row[field]!==terms[field])throw Error('Vorhandene Vertragsdaten dürfen nicht geändert werden.');
  result[field]=terms[field]||row[field]||null;
 }
 if(result.startDate&&result.startDate>date)throw Error('Anlagebeginn liegt nach dem Stichtag.');
 return normalizeCashTerms(result);
}

export function prepareSavingsAddition(source,{date,rows,images=[]},accountId){
 const account=source.accounts.find(a=>a.id===accountId);
 const type=savingsObservationType(source,account),[row]=rows;
 if(!type||images.length||rows.length!==1||row.image||row.type!==type||row.account!==account.name||
    row.rate||row.currency&&row.currency!=='EUR'||type==='flex'&&(row.startDate||row.maturityDate))
  throw Error('Bitte ein leeres EUR-Sparkonto und die passende Vertragsart auswählen.');
 const provider=source.providers.find(p=>p.id===account.providerId);
 return planHoldings(source,{date,rows},{account,provider});
}

// Only an explicitly identified securities account can receive additional
// manual ETF observations. Never extend this permission to image suggestions.
export function prepareDepotAddition(source,{date,rows,images=[]},accountId){
 const account=source.accounts.find(a=>a.id===accountId&&a.type==='securities');
 const provider=account&&source.providers.find(p=>p.id===account.providerId);
 if(!provider||images.length||rows.some(r=>r.type!=='etf'||r.image||r.account!==account.name))
  throw Error('Bitte das Wertpapierdepot erneut auswählen.');
 const existing=source.positions.filter(p=>p.accountId===account.id);
 if(rows.some(row=>existing.some(p=>sameFund(p,row))))
  throw Error('Mögliche Überschneidung im selben Depot. Bitte die vorhandene Position prüfen.');
 return planHoldings(source,{date,rows},{account,provider});
}

function planHoldings(source,{date,rows,depotTotal='',partial=false,images=[]},target,selectedAccounts=[]){
 if(!validCalendarDate(date)||date>localToday())throw Error('Bitte den belegten Stichtag bis heute angeben.');
 if(target&&source.openingPositions.some(o=>o.setupObservation&&o.asOf!==date))
  throw Error('Weitere Bestandsnachweise benötigen denselben Stichtag wie bei der Einrichtung.');
 if(!rows.length)throw Error('Bitte mindestens eine Position ergänzen.');
 const draft=structuredClone(source),groups=new Map(),seen=new Set();
 const {conflicts}=depotEvidence(images,date);
 for(const [index,row] of rows.entries()){
  try{
   if(!Object.hasOwn(setupTypes,row.type))throw Error('Anlageart auswählen.');
   const [defaultProvider,providerType,accountType,label]=setupTypes[row.type];
   const providerName=target?.provider.name??defaultProvider;
   const cash=accountType==='savings',fixed=row.type==='fixed',crypto=row.type==='crypto';
   const accountName=(row.account||'').trim(),currency=cash?'EUR':row.currency;
   if(row.dateChoices&&!row.sourceDate)throw Error('Stichtag der Bildzeile zuordnen.');
   if(row.sourceDate&&row.sourceDate!==date)throw Error('Stichtag und Bilddatum weichen ab. Nur Belege desselben Tages verwenden.');
   if(row.isinChoices&&!row.isin?.trim())throw Error('Mehrere ISIN im Bild. Bitte die ISIN der Position angeben.');
   for(const key of Object.keys(row.unclear||{})){
    const value=String(row[key]??'').trim();
    if(!value||ambiguousNumber(value))throw Error('Bildwert '+row.unclear[key]+' ohne Tausendertrennzeichen neu eingeben.');
    setupNumber(value);
   }
   if(row.type==='etf'&&(row.totalChoices||conflicts.length)&&(!depotTotal.trim()||ambiguousNumber(depotTotal.trim())))
    throw Error('Depotsumme ohne Tausendertrennzeichen neu eingeben.');
   if(!accountName||accountName.length>100)throw Error('Kontonamen prüfen.');
   if(!POSITION_CURRENCIES.includes(currency))throw Error('Kurswährung prüfen.');
   let provider=target?.provider,prior=target?.account;
   if(!target){
    const {providers,accounts,ambiguous}=holdingMatches(draft,providerName,accountName);
    const id=selectedAccounts[index];
    if(ambiguous||id){
     prior=accounts.find(a=>a.id===id&&a.type==='securities');
     if(!id||!ambiguous||row.type!=='etf'||row.image||!prior)
      throw Error('Anbieter oder Konto nicht eindeutig. Bitte das passende Depot auswählen oder die Namen unter „Mehr“ prüfen.');
     provider=providers.find(p=>p.id===prior.providerId);
    }else{
     [provider]=providers;[prior]=accounts;
    }
   }
   if(prior&&(cash&&!target||prior.type!==accountType))throw Error('Dieser Kontoname ist vergeben. Jeden Vertrag einzeln benennen.');
   const cashTerms=fixed?{version:1,fixedTerm:true,status:'unknown',outcome:'unconfirmed',
    startDate:row.startDate||null,maturityDate:row.maturityDate||null}:null;
   // A stated rate is evidence for that day only. It does not date the contract.
   const interestTerms=cash&&row.rate?.trim()?{version:1,dayCount:'unknown',
    rates:[{fromDate:date,knownThrough:date,annualRateExact:row.rate.trim()}]}:null;
   const {account}=appendOnboardingAccount(draft,{providerId:provider?.id||'__new__',providerName,providerType,
    accountId:prior?.id||'__new__',accountName,accountType,accountCurrency:'EUR',cashTerms,interestTerms});
   if(target&&fixed)account.cashTerms=supplementTermDates(account.cashTerms,row,date);
   const name=cash?label:(row.name||'').trim(),symbol=cash?'EUR':(row.symbol||'').trim().toUpperCase();
   const network=crypto?(row.network||'').trim():'',isin=row.type==='etf'?(row.isin||'').trim().toUpperCase():'';
   if(isin&&!checkISIN(isin))throw Error('ISIN prüfen oder bei unklarer Zuordnung leer lassen.');
   if(crypto&&(!symbol||!network))throw Error('Token und Netzwerk getrennt angeben.');
   if(!name||name.length>110||symbol.length>32||network.length>60)throw Error('Bezeichnung, Kürzel oder Netzwerk prüfen.');
   const quantity=setupNumber(row.quantity),price=cash?'1':(row.price?.trim()?setupNumber(row.price):null);
   const key=JSON.stringify([account.id,crypto?symbol:isin||norm(name),norm(network)]);
   if(seen.has(key)||row.type==='etf'&&rows.slice(0,index).some(other=>
    other.type==='etf'&&norm(other.account)===norm(accountName)&&sameFund(row,other)))
    throw Error('Mögliche Überschneidung im selben Konto. Doppelte Zeile entfernen oder unterschiedliche Depots bzw. ISIN zuordnen.');
   seen.add(key);
   // The editor already routes quantity changes for managed positions through
   // the explicit correction dialog, preserving the original dated observation.
   const p=createPosition({providerId:account.providerId,accountId:account.id,kind:cash?'cash':row.type,
    managementSource:'transactions',
    name,symbol,isin,currency,quantity,price:price??'0',
    fxRate:currency!=='EUR'&&row.fx?.trim()?setupNumber(row.fx):null,
    quoteSource:!cash&&price?'Bestandsnachweis':null,quoteAsOf:!cash&&price?date:null,
    priceStatus:price?null:'Kurs fehlt – Bewertung offen',
    notes:[network?'Netzwerk: '+network:'',crypto&&partial?'Teilbestand am '+date:'',
     row.rounded?'Gerundete Menge am '+date:''].filter(Boolean).join(' · ')},draft);
   draft.positions.push(p);
   if(!groups.has(providerName))groups.set(providerName,{name:providerName,items:[],warnings:[]});
   const group=groups.get(providerName);
   group.items.push({p,account,network,index,value:price?signedPositionValueExact(p):null});
   if(!price||p.fxRate==null)group.warnings.push(name+' · Kurs oder EUR-Wechselkurs fehlt.');
   if(row.type==='etf'&&!isin)group.warnings.push(name+' · ISIN offen.');
   if(row.reported&&price&&p.fxRate!=null){
    const reported=reportedValue(row).match(/^([0-9.,]+)\s*(?:EUR|€)$/i);
    if(reported&&units(setupNumber(reported[1]))!==units(signedPositionValueExact(p)))
     group.warnings.push(name+' · Berechneter Gegenwert weicht vom Bild ab.');
   }
   if(fixed&&group.items.some(item=>item.p.id!==p.id&&item.account.cashTerms?.fixedTerm&&item.p.quantityExact===quantity))
    group.warnings.push('Gleicher Betrag · Bitte prüfen, ob es sich um getrennte Festgeldverträge handelt.');
   if(row.rounded)group.warnings.push(name+' · Gerundete Menge anhand der Quelle prüfen.');
  }catch(error){throw Error('Position '+(index+1)+' · '+error.message);}
 }
 const added=new Set(draft.positions.slice(source.positions.length).map(p=>p.id));
 captureOpenings(draft,{positionIds:added,preserveExisting:true});
 for(const opening of draft.openingPositions){
  if(!added.has(opening.positionId))continue;
  opening.asOf=date;
  opening.setupObservation=true;
 }
 rebuildAssets(draft);
 if(!ledgerQuantityAudit(draft).ok)throw Error('Bestand und Nachweise widersprechen sich.');
 safeImport(draft);
 for(const group of groups.values()){
  group.total=group.items.some(item=>item.value===null)?null:positionValuation(group.items.map(i=>i.p)).totalExactEUR;
  if(group.name==='Ledger'&&partial)group.warnings.push('Teilbestand · Nur sichtbare Positionen erfasst. Screenshot ergänzen oder Teilmenge bestätigen.');
  if(group.name==='Flatex'&&depotTotal.trim()){
   const reported=setupNumber(depotTotal);
   if(group.total===null)group.warnings.push('Depotsumme wegen fehlender Bewertung nicht prüfbar.');
   else if(units(group.total)!==units(reported))group.warnings.push('Differenz zur Depotsumme: '+exact(units(group.total)-units(reported))+' EUR. Mengen, Kurse und Rundung prüfen.');
  }
 }
 return {draft,groups:[...groups.values()]};
}
