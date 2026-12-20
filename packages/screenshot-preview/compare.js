import {prepareHoldings,setupNumber,setupTypes} from '../../src/setup-holdings.js';
import {POSITION_CURRENCIES,safeNumber} from '../../src/model.js';
import {localToday,normalizeCashTerms} from '../../src/cash-terms.js';
import {normalizeInterestTerms} from '../../src/interest-scenario.js';
import {providerExact} from '../../src/onboarding-suggestions.js';
import {validCalendarDate} from '../../src/transactions.js';
import {exact,units,mul} from '../../src/decimal.js';
import {amounts} from './contract.js';

const norm = value=>value?.trim().toLowerCase()||'';
const key = (...tokens)=>JSON.stringify(tokens.map(norm));
const cash = type=>type==='fixed'||type==='flex';
const latest = days=>days.filter(validCalendarDate).sort().at(-1)||null;
const sameProvider = (a,b)=>norm(a)===norm(b)||Boolean(providerExact(a)&&providerExact(a)===providerExact(b));

export function isSetup(model){
 return ['positions','bookings','journalEntries','openingPositions','externalCashFlows','snapshots'].every(k=>!model[k].length);
}

export function entryTitle(model){
 return isSetup(model)?'Portfolio einrichten':'Positionen aktualisieren';
}

// Only dated evidence of quantities counts. Quote times and snapshot dates are never evidence.
export function journalDates(model){
 const history=new Map(),corrections=new Map();
 for(const booking of model.bookings){
  if(booking.type==='correction' && booking.id?.startsWith('w07-') && booking.journalEntryId)
   corrections.set(booking.journalEntryId,booking);
 }
 const confirmed=new Map();
 for(const entry of model.journalEntries){
  const correction=corrections.get(entry.id);
  for(const post of entry.postings||[]){
   if(entry.type==='correction' && correction && correction.positionId===post.positionId && correction.date===entry.date)
    confirmed.set(post.positionId,latest([confirmed.get(post.positionId),entry.date]));
   else history.set(post.positionId,latest([history.get(post.positionId),entry.date]));
  }
 }
 return {confirmed,history};
}

function inventory(model){
 const openings=new Map(model.openingPositions.map(o=>[o.positionId,o]));
 const providers=new Map(model.providers.map(p=>[p.id,p.name]));
 const accounts=new Map(model.accounts.map(a=>[a.id,a]));
 const {confirmed,history}=journalDates(model);
 return model.positions.map(p=>{
  const opening=openings.get(p.id);
  const account=accounts.get(p.accountId);
  const date=latest([opening?.setupObservation && opening.asOf,p.depotStatement?.date,
   p.kind==='cash' && opening?.setupObservation && confirmed.get(p.id)]);
  // SW629 records a setup token's network in the first segment of its notes.
  const network=opening?.setupObservation && !p.wallet?.enabled ? p.notes?.match(/^Netzwerk: ([^·]+)/)?.[1].trim() : null;
  return {p,account,provider:providers.get(p.providerId),date,network,history:history.get(p.id)};
 });
}

function review(item,message){
 item.status='review';
 if(!item.issues.includes(message))item.issues.push(message);
}

// SW629's ISIN check is private to prepareHoldings. Keep the update path independent
// of that first-import operation and check parity until the shared export can ship.
function checkISIN(code){
 if(!/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(code))return false;
 const digits=code.replace(/[A-Z]/g,c=>String(parseInt(c,36)));
 let sum=0;
 for(let i=0;i<digits.length;i++){
  const n=Number(digits[digits.length-1-i])*(i%2+1);
  sum+=n>9?n-9:n;
 }
 return sum%10===0;
}

function inspect(item,day,today){
 const {row:r}=item;
 const check=msg=>review(item,msg);
 if(!r.date || r.date>today || day && r.date!==day)check('Stichtag klären');
 if(r.uncertain.length)check('Unsichere Angaben prüfen');
 if(amounts.some(k=>r[k]?.state==='rounded'))check('Gerundeten Wert prüfen');
 if(!r.account)check('Konto oder Vertrag fehlt');
 if(r.reported && !POSITION_CURRENCIES.includes(r.reportedCurrency))check('Währung des Gegenwerts prüfen');
 if(r.type==='total'){
  if(!r.provider || !r.reported?.exact)check('Summe nicht zuordenbar');
  return;
 }
 if(!Object.hasOwn(setupTypes,r.type)||!sameProvider(r.provider,setupTypes[r.type][0]))check('Anbieter oder Anlageart unklar');
 if(r.type==='etf' && !checkISIN(r.isin||''))check('ISIN prüfen');
 if(r.type==='crypto' && (!r.network||!r.symbol))check('Token und Netzwerk prüfen');
 if(!cash(r.type) && !r.name)check('Bezeichnung fehlt');
 if(cash(r.type) ? r.currency!=='EUR'||r.price : !POSITION_CURRENCIES.includes(r.currency))
  check('Währung oder Kurs prüfen');
 if(!cash(r.type)&&!r.price)item.notes.push('Kurs fehlt');
 try{
  safeNumber(setupNumber(r.quantity?.exact));
  if(r.price)safeNumber(setupNumber(r.price.exact));
  if(r.type==='fixed')normalizeCashTerms({version:1,fixedTerm:true,status:'unknown',outcome:'unconfirmed',
   startDate:r.startDate,maturityDate:r.maturityDate});
  if(r.rate)normalizeInterestTerms({version:1,dayCount:'unknown',rates:[{fromDate:r.date,annualRateExact:r.rate.exact}]});
 }catch{check('Menge, Kurs, Zins oder Laufzeit prüfen');}
 if(item.status==='review')return;
 if(cash(r.type))item.value=r.quantity.exact;
 else if(r.price){
  item.value=exact(mul(units(r.quantity.exact),units(r.price.exact)));
  if(item.value.split('.')[0].length>32){item.value=null;check('Gegenwert zu groß');}
 }
 if(r.reported && (r.reportedCurrency!==r.currency||item.value!==r.reported.exact))check('Gegenwert nicht belegt');
}

function match(item,inventory,seen){
 const {row:r}=item;
 const account=inventory.filter(x=>sameProvider(r.provider,x.provider)&&norm(x.account?.name)===norm(r.account));
 if(!account.length)return;
 const candidates=account.filter(({p,network})=>{
  if(r.type==='etf')return p.isin===r.isin || (!p.isin&&norm(p.name)===norm(r.name));
  if(r.type==='crypto')return norm(p.symbol)===norm(r.symbol)&&(!network||norm(network)===norm(r.network));
  return cash(r.type);
 });
 if(new Set(account.map(x=>x.p.accountId)).size>1 || candidates.length>1)return review(item,'Mehrere mögliche Zuordnungen');
 if(!candidates.length){
  if(account.some(x=>x.account.type!==setupTypes[r.type][2] || x.date && x.date>r.date))
   review(item,'Kontotyp oder bisheriger Stichtag widerspricht dem Bild');
  return;
 }
 const [{p,date,network,history,account:a}]=candidates;
 if(a.type!==setupTypes[r.type][2] || p.kind!==(cash(r.type)?'cash':r.type) ||
  r.type==='etf'&&!p.isin || r.type==='crypto'&&!network ||
  cash(r.type)&&Boolean(a.cashTerms?.fixedTerm)!==(r.type==='fixed') || p.valuationMode==='excluded')
  return review(item,'Zuordnung zum bisherigen Bestand prüfen');
 seen.add(p.id);
 item.positionId=p.id;
 item.before=p.quantityExact;
 item.previousDate=date;
 item.previousPrice=!cash(r.type)&&p.priceExact!=='0'?p.priceExact:null;
 if(!date || !r.date || history && history>=r.date)return review(item,'Stichtag mit Historie abgleichen');
 if(r.date<date)return review(item,'Älter als der bestätigte Stand');
 if(r.currency && p.currency!==r.currency)return review(item,'Währung weicht ab');
 if(r.type==='fixed' && ['startDate','maturityDate'].some(k=>r[k]&&a.cashTerms[k]!==r[k]))
  return review(item,'Vertragsdaten weichen ab');
 if(r.rate && r.rate.exact!==a.interestTerms?.rates.at(-1)?.annualRateExact)
  return review(item,'Zinsangabe zum Vertrag prüfen');
 const delta=units(r.quantity.exact)-units(item.before);
 item.delta=exact(delta);
 const quoteChanged=r.price && item.previousPrice!==r.price.exact;
 if(r.date===date&&(delta||quoteChanged))return review(item,'Widerspruch am selben Stichtag');
 item.status=delta?'changed':quoteChanged?'price':'same';
 if(delta)item.notes.push('Bestandsdifferenz mit der Historie prüfen. Kein Kauf oder Zahlungsfluss.');
}

function overlap(items){
 const groups=new Map();
 for(const item of items){
  const {row:r}=item;
  if(!r.account||!Object.hasOwn(setupTypes,r.type))continue;
  const id=key(setupTypes[r.type][0],r.account,r.type==='etf'?r.isin:r.type==='crypto'?r.symbol:'',r.network);
  if(!groups.has(id))groups.set(id,[]);
  groups.get(id).push(item);
 }
 for(const group of groups.values()){
  if(group.length<2)continue;
  const [first,...others]=group;
  const signature=({row:r})=>[r.date,r.type,r.quantity?.exact,r.price?.exact,r.currency,r.rate?.exact,r.startDate,r.maturityDate];
  const distinct=field=>new Set(group.map(i=>i.row[field]?.exact).filter(Boolean)).size;
  if(group.some(i=>i.status==='review'||cash(i.row.type)) || distinct('reported')>1 ||
   others.some(i=>JSON.stringify(signature(i))!==JSON.stringify(signature(first)))){
   group.forEach(i=>review(i,'Überschneidung oder getrennte Positionen klären'));
  }else{
   for(const item of others){
    item.status='duplicate';
    item.notes.push('Überschneidung mit Bild '+first.image+' · nur einmal gezählt');
   }
  }
 }
}

function checkTotals(items,totals){
 for(const total of totals){
  const r=total.row;
  const lines=items.filter(i=>sameProvider(i.row.provider,r.provider)&&norm(i.row.account)===norm(r.account)&&
   i.row.date===r.date && i.status!=='duplicate');
  if(!lines.length || lines.some(i=>i.value==null||i.row.currency!==r.reportedCurrency||i.status==='review')){
   review(total,'Summe nicht prüfbar');
  }else{
   total.calculated=exact(lines.reduce((n,i)=>n+units(i.value),0n));
   if(total.calculated!==r.reported.exact)review(total,'Summe weicht ab');
  }
  if(total.status==='review')lines.forEach(i=>review(i,'Kontrollsumme prüfen'));
 }
}

export function setupRow({row:r}){
 return {...r,sourceDate:r.date,...Object.fromEntries(amounts.map(k=>[k,r[k]?.exact||'']))};
}

export function compare(model,observations,day){
 const existing=inventory(model),seen=new Set(),today=localToday();
 const first=isSetup(model);
 const dates=new Set(observations.map(o=>o.row.date).filter(Boolean));
 const date=day || (dates.size===1?[...dates][0]:null);
 const items=[],totals=[],warnings=[];
 for(const observation of observations){
  const total=observation.row.type==='total';
  const item={...observation,status:total?'total':'new',issues:[],notes:[]};
  if(day && !item.row.date)item.row={...item.row,date:day};
  if(item.coverage!=='complete')item.notes.push('Teilbild oder Umfang offen · Screenshot ergänzen');
  inspect(item,date,today);
  if(!date && dates.size>1)review(item,'Unterschiedliche Stichtage');
  (total?totals:items).push(item);
 }
 overlap(items);
 if(!first)for(const item of items)if(item.status==='new')match(item,existing,seen);
 checkTotals(items,totals);
 const selected=items.filter(i=>i.selected && ['new','changed','price'].includes(i.status));
 let validated=0;
 if(first && selected.length){
  try{
   const result=prepareHoldings(model,{date,rows:selected.map(setupRow),partial:selected.some(i=>i.coverage!=='complete')});
   validated=result.draft.positions.length;
   for(const group of result.groups)warnings.push(...group.warnings);
  }catch(error){warnings.push(error.message);}
 }
 const sums=new Map();
 for(const item of items){
  if(!item.selected || ['review','duplicate'].includes(item.status) || item.value==null)continue;
  const {provider,currency,date}=item.row;
  const id=key(provider,currency,date);
  const group=sums.get(id)||{provider,currency,date,value:0n,count:0};
  group.value+=units(item.value);
  group.count++;
  sums.set(id,group);
 }
 const missing=existing.filter(x=>!seen.has(x.p.id)).map(x=>({
  provider:x.provider,account:x.account?.name,name:x.p.name,quantity:x.p.quantityExact,date:x.date
 }));
 const sources=new Map();
 for(const {p,provider,account,date} of existing){
  const prior=sources.get(p.accountId);
  sources.set(p.accountId,{provider,account:account?.name,date:latest([date,prior?.date])});
 }
 return {date,items,totals,missing,sums:[...sums.values()].map(g=>({...g,value:exact(g.value)})),sources:[...sources.values()],validated,warnings};
}
