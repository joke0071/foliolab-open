import {checkISIN,holdingInstrument,observedHoldings,validateHoldingObservations} from './holding-observations.js';
import {ambiguousNumber} from './setup-images.js';
import {createPosition,safeImport,POSITION_CURRENCIES} from './model.js';
import {appendOnboardingAccount} from './asset-wizard-core.js';
import {providerExact} from './onboarding-suggestions.js';
import {captureOpenings,validCalendarDate,ledgerQuantityAudit} from './transactions.js';
import {localToday,normalizeCashTerms} from './cash-terms.js';
import {units,exact,SCALE} from './decimal.js';
import {historicalJournalReplay,historicalQuantityRows} from './historical-position-value.js';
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

function planHoldings(source,{date,rows,depotTotal='',partial=false,images=[]},target,selectedAccounts=[],observation=false){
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
   if(prior&&(cash&&!target&&(!observation||savingsObservationType(draft,prior)!==row.type)||prior.type!==accountType))throw Error('Dieser Kontoname ist vergeben. Jeden Vertrag einzeln benennen.');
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
    name,symbol,isin,currency,quantity:observation?'0':quantity,price:price??'0',
    fxRate:currency!=='EUR'&&row.fx?.trim()?setupNumber(row.fx):null,
    quoteSource:!cash&&price?'Bestandsnachweis':null,quoteAsOf:!cash&&price?date:null,
    priceStatus:price?null:'Kurs fehlt – Bewertung offen',
    notes:[network?'Netzwerk: '+network:'',crypto&&partial?'Teilbestand am '+date:'',
     row.rounded?'Gerundete Menge am '+date:''].filter(Boolean).join(' · ')},draft);
   draft.positions.push(p);
   // The new position is only an identity for a later CSV. No observed
   // quantity becomes an opening lot, not even temporarily in the journal.
   if(observation)continue;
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
  if(observation||!added.has(opening.positionId))continue;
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

const historyIssue='Stichtag mit Historie abgleichen',sumIssue='Kontrollsumme prüfen';
const tokenIssue='Zuordnung zum bisherigen Bestand prüfen',multipleIssue='Mehrere mögliche Zuordnungen';

// #727 only knows the network of setup tokens. Resolve that specific ambiguity
// before comparing a later quantity. All previously opaque peers of the same
// ticker must have a bound W07 identity, even when their notes name a chain.
function tokenContext(model,current){
 const setup=new Set(model.openingPositions.filter(o=>o.setupObservation).map(o=>o.positionId));
 const latest=new Map(model.holdingObservations?.map(o=>[o.positionId,o.instrument]));
 return (account,symbol,instrument,issue)=>{
  const peers=current.positions.filter(p=>p.accountId===account.id&&norm(p.symbol)===norm(symbol));
  const opaque=peers.filter(p=>!setup.has(p.id));
  if(!opaque.length||opaque.some(p=>!latest.has(p.id)))return false;
  const known=peers.filter(p=>setup.has(p.id)).map(p=>holdingInstrument(p,account));
  if(known.some(id=>!id))return false;
  const confirmed=opaque.map(p=>latest.get(p.id));
  if([...known,...confirmed].filter(id=>id===instrument).length!==1)return false;
  const count=opaque.length+known.filter(id=>id===instrument).length;
  return issue===(count===1?tokenIssue:multipleIssue);
 };
}

function sameTotalAccount(a,b){
 return norm(a.account)===norm(b.account)&&(norm(a.provider)===norm(b.provider)||
  providerExact(a.provider)&&providerExact(a.provider)===providerExact(b.provider));
}

// Recheck only the dependent #727 checksum warning. Every contributing
// ETF row must have passed the independent binding and date checks first.
function recheckTotal(total,lines,date,journalRows){
 const {row:r,issues}=total;
 if(total.status!=='review'||total.coverage!=='complete'||r.type!=='total'||r.date!==date||
    issues?.length!==1||issues[0]!=='Summe nicht prüfbar'||r.uncertain?.length!==0||
    r.reported?.state!=='exact'||!lines.some(({item})=>item.issues?.includes(historyIssue)))return false;
 if(lines.some(({row})=>row.status==='new')){
  if(lines.length!==2||r.reportedCurrency!=='EUR'||!lines.some(({row})=>journalRows.has(row))||
     lines.some(({item})=>item.selected!==true))return false;
 }
 let sum=0n;
 try{
  for(const {item,row} of lines){
   if(row.reason||!row.status||row.type!=='etf'||row.currency!==r.reportedCurrency||
      item.coverage!=='complete'||!row.price||setupNumber(row.price)!==row.price||
      item.issues.at(-1)!==sumIssue||row.accountId!==lines[0].row.accountId)return false;
   const product=units(row.quantity)*units(row.price);
   if(product%SCALE||exact(product/SCALE)!==item.value||
      item.row.reported&&(item.row.reportedCurrency!==row.currency||item.row.reported.exact!==item.value))return false;
   sum+=product/SCALE;
  }
  return exact(sum)===r.reported.exact;
 }catch{return false;}
}

// The adapter supplies the verified #727 comparison and, separately, local
// account/position bindings by item ID. Never accept IDs from an image row.
// A null position is an explicit proposal for a new identity in that account.
export function compareHoldingUpdates(model,view,bindings,targetId){
 const {date,items,totals}=view;
 if(view.busy||view.closed||!Array.isArray(items)||!items.length||items.length>16*32||
    !Array.isArray(totals)||!validCalendarDate(date)||date>localToday()||
    new Set(items.map(item=>item.id)).size!==items.length)
  throw Error('Bitte Bildauswahl und gemeinsamen Stichtag prüfen.');
 validateHoldingObservations(model);
 const current=observedHoldings(model),resolveToken=tokenContext(model,current);
 const journalRows=new Set();
 let replay;
 const previous=new Map(model.openingPositions.map(o=>[o.positionId,o.asOf]));
 const lastBooking=new Map(),laterPostings=new Set(),seen=new Set(),groups=new Map(),accountDays=new Map();
 for(const p of current.positions){
  const day=p.observation?.asOf||previous.get(p.id);
  if(day>(accountDays.get(p.accountId)||''))accountDays.set(p.accountId,day);
 }
 for(const entry of model.journalEntries)for(const {positionId,quantityDeltaExact} of entry.postings){
  if(entry.date>=date)laterPostings.add(positionId);
  if(quantityDeltaExact!=null&&entry.date>(lastBooking.get(positionId)||''))lastBooking.set(positionId,entry.date);
 }
 const rows=items.map(item=>{
  const {row:r,image,id,issues,status}=item;
  const row={image,name:r.name||r.account,account:r.account,provider:r.provider,partial:item.coverage!=='complete'};
  const skip=reason=>Object.assign(row,{reason});
  const binding=Object.hasOwn(bindings,id)&&bindings[id];
  const type=Object.hasOwn(setupTypes,r.type)&&setupTypes[r.type];
  if(!type||!binding||!Number.isInteger(image)||image<1||image>16||r.date!==date||
     !r.account?.trim()||!Array.isArray(issues)||!Array.isArray(r.uncertain)||r.uncertain.length||
     !POSITION_CURRENCIES.includes(r.currency)||!r.quantity||
     [r.quantity,r.price,r.reported,r.rate].some(v=>v!=null&&v.state!=='exact'))
   return skip('Angaben oder Zuordnung prüfen.');
  if(status==='duplicate')return skip('Überschneidung · nur einmal gezählt.');
  const checkSum=status==='review'&&r.type==='etf'&&issues.at(-1)===sumIssue&&
   totals.some(t=>t.status==='review'&&sameTotalAccount(t.row,r));
  const findings=checkSum?issues.slice(0,-1):issues;
  const historyOnly=status==='review'&&findings.length===1&&findings[0]===historyIssue;
  const tokenReview=status==='review'&&r.type==='crypto'&&findings.length===1&&[tokenIssue,multipleIssue].includes(findings[0]);
  if(!historyOnly&&!tokenReview&&(findings.length||!checkSum&&!['changed','same','price','new'].includes(status)))
   return skip(issues.join(' ')||'Angaben prüfen.');
  const {providerId,accountId,positionId}=binding;
  const {accounts,providers,ambiguous}=holdingMatches(model,r.provider,r.account);
  const a=accounts.find(a=>a.id===accountId&&a.providerId===providerId);
  const provider=providerExact(r.provider);
  if(norm(r.provider)!==norm(type[0])&&(!provider||provider!==providerExact(type[0]))||targetId&&accountId!==targetId||
     !providers.some(p=>p.id===providerId)||!a||a.type!==type[2])
   return skip('Konto oder Anbieter nicht eindeutig zugeordnet.');
  if(date<accountDays.get(accountId)){
   row.prior=accountDays.get(accountId);
   return skip('Älter als der bestätigte Stand dieses Kontos.');
  }
  const cash=type[2]==='savings',crypto=r.type==='crypto';
  const instrument=cash?r.type:crypto?JSON.stringify([r.symbol?.toUpperCase(),norm(r.network)]):r.isin;
  if(cash&&(r.currency!=='EUR'||a.currency!=='EUR'||Boolean(a.cashTerms?.fixedTerm)!==(r.type==='fixed')||
      ['startDate','maturityDate'].some(k=>r[k]&&r[k]!==a.cashTerms?.[k])||
      r.rate&&r.rate.exact!==a.interestTerms?.rates.at(-1)?.annualRateExact)||
     crypto&&(!r.symbol||!r.network)||r.type==='etf'&&(!checkISIN(r.isin)||binding.isin!==r.isin))
   return skip('Kennung, Netzwerk oder Vertrag prüfen.');
  if(tokenReview&&(ambiguous||!resolveToken(a,r.symbol,instrument,findings[0])))return skip(findings[0]);
  const candidates=current.positions.filter(p=>p.accountId===accountId&&(cash||
   (crypto?norm(p.symbol)===norm(r.symbol)&&(!holdingInstrument(p,a)||holdingInstrument(p,a)===instrument):sameFund(p,r))));
  const p=candidates[0];
  const isNew=positionId===null;
  // #727 also changes unmatched rows to review when a peer prevents the sum.
  // Keep the new identity provisional until recheckTotal verifies both rows.
  const pendingNew=checkSum&&!findings.length&&!Object.hasOwn(item,'before');
  if(isNew?(ambiguous||status!=='new'&&!pendingNew||candidates.length||cash&&savingsObservationType(model,a)!==r.type):
     candidates.length!==1||p.id!==positionId||p.currency!==r.currency||p.archived||
     holdingInstrument(p,a)!==instrument||p.observationConflict&&date<=lastBooking.get(p.id))
   return skip('Position nicht eindeutig zugeordnet.');
  let quantity;
  try{quantity=setupNumber(r.quantity.exact);}catch{return skip('Menge prüfen.');}
  if(quantity!==r.quantity.exact)return skip('Menge prüfen.');
  const key=JSON.stringify([accountId,instrument]);
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(row);
  Object.assign(row,{providerId,accountId,positionId,instrument,quantity,price:r.price?.exact,
   currency:r.currency,isin:r.isin,symbol:r.symbol,network:r.network,type:r.type});
  if(isNew)return Object.assign(row,{status:'new',selected:item.selected===true});
  seen.add(p.id);
  const history=lastBooking.get(p.id);
  const prior=[p.observation?.asOf,previous.get(p.id),p.depotStatement?.date,history].filter(Boolean).sort().at(-1);
  if(!prior||laterPostings.has(p.id)||historyOnly&&!history&&!p.observation)
   return skip('Stichtag mit Historie abgleichen.');
  if(historyOnly&&!p.observation){
   replay??=historicalJournalReplay(model);
   const [basis]=historicalQuantityRows(model,p.id,[history],replay);
   if(basis.quantityExact!==p.quantityExact)return skip(historyIssue);
   if(!Object.hasOwn(item,'before')||item.before===basis.quantityExact)journalRows.add(row);
  }
  const before=p.quantityExact,delta=exact(units(quantity)-units(before));
  const price=p.priceExact;
  Object.assign(row,{prior,before,delta,previousPrice:price,name:p.name});
  if(date<prior)return skip('Älter als der bestätigte Stand.');
  if(date===prior)return skip(delta==='0'?'Bereits bestätigt.':'Widerspruch am selben Stichtag.');
  const change=delta!=='0'?'changed':row.price&&row.price!==price?'price':'same';
  return Object.assign(row,{status:change,selected:item.selected===true&&change==='changed'});
 });
 for(const group of groups.values())if(group.length>1)for(const row of group){
  row.reason='Überlappende Angaben klären.';row.selected=false;
 }
 for(const total of totals){
  if(total.status==='total')continue;
  const lines=items.map((item,i)=>({item,row:rows[i]})).filter(({item})=>
   item.status!=='duplicate'&&sameTotalAccount(total.row,item.row));
  if(recheckTotal(total,lines,date,journalRows))continue;
  for(const {row} of lines){
   row.reason||=sumIssue;row.selected=false;seen.delete(row.positionId);
  }
 }
 return {date,rows,missing:model.positions.filter(p=>!seen.has(p.id)&&(!targetId||p.accountId===targetId)).length};
}

export function prepareHoldingUpdates(model,comparison){
 const {date}=comparison;
 const rows=comparison.rows.filter(r=>r.selected===true&&!r.reason);
 if(!rows.length)throw Error('Bitte mindestens eine Änderung oder einen neueren Stichtag auswählen.');
 const additions=rows.filter(r=>r.status==='new');
 const draft=additions.length?planHoldings(model,{date,rows:additions},null,[],true).draft:structuredClone(model);
 let index=model.positions.length;
 for(const row of rows){
  const p=row.status==='new'?draft.positions[index++]:draft.positions.find(p=>p.id===row.positionId);
  const account=draft.accounts.find(a=>a.id===row.accountId);
  if(!p||p.providerId!==row.providerId||holdingInstrument(p,account)!==row.instrument)
   throw Error('Zuordnung geändert. Bitte erneut prüfen.');
  (draft.holdingObservations??=[]).push({positionId:p.id,providerId:p.providerId,accountId:p.accountId,
   instrument:row.instrument,asOf:date,quantityExact:row.quantity});
 }
 safeImport(draft);
 return {draft,updates:rows};
}
