import {accountLiquidity,accountCashNominal,LIQUIDITY_LABELS,localToday} from './cash-terms.js';
import {validCalendarDate} from './transactions.js';
const dateLabel=value=>value?value.split('-').reverse().join('.'):'Nicht hinterlegt';
const reasonLabel={
 'not-recorded':'Verfügbarkeit noch nicht angegeben',
 'not-started':'Vertragsbeginn liegt noch in der Zukunft',
 'maturity-review':'Fälligkeit erreicht · Auszahlung oder Wiederanlage prüfen',
 'missing-maturity':'Fälligkeitsdatum fehlt',
 'future-confirmation':'Bestätigung liegt nach dem gewählten Bewertungstag',
 'paid-out':'Auszahlung laut Beleg bestätigt · Kontostand gesondert prüfen',
 'renewed':'Wiederanlage laut Beleg bestätigt',
 'renewed-missing-maturity':'Wiederanlage laut Beleg bestätigt · neue Fälligkeit fehlt',
 'fixed-term':'Vertrag läuft',
 'user-stated':'Vom Nutzer angegeben'
};
export function cashTermsAccountHint(account,esc,asOf=localToday()){
 if(!account.cashTerms)return '';
 const state=accountLiquidity(account,asOf);
 return '<span class="liquidity-status liquidity-'+state.status+'">'+esc(LIQUIDITY_LABELS[state.status])+'</span>'+
  '<span class="liquidity-note">'+esc(reasonLabel[state.reason])+ (state.maturityDate?' · Fällig '+dateLabel(state.maturityDate):'')+'</span>';
}
export function renderCashTermsOverview(model,esc,{asOf=localToday(),open=false,mask=null}={}){
 if(!model.accounts.some(a=>a.cashTerms))return '';
 const start='<details id="cashTermsOverview" class="cash-terms-overview performance-details"'+(open?' open':'')+'><summary><span>Liquidität und Fälligkeiten</span>';
 if(mask)return start+'</summary><p>'+esc(mask)+'</p></details>';
 const accounts=model.accounts.filter(a=>a.cashTerms||model.positions.some(p=>p.accountId===a.id&&p.kind==='cash'));
 const rows=accounts.map(account=>({account,state:accountLiquidity(account,asOf)}));
 const counts={free:0,bound:0,unknown:0};for(const row of rows)counts[row.state.status]++;
 rows.sort((a,b)=>(a.state.maturityDate||'9999').localeCompare(b.state.maturityDate||'9999')||a.account.name.localeCompare(b.account.name));
 const markup=rows.map(({account,state})=>{
  const provider=model.providers.find(p=>p.id===account.providerId),amount=accountCashNominal(model,account);
  return '<div class="cash-term-row" data-cash-account="'+esc(account.id)+'"><div><strong>'+esc(account.name)+'</strong>'+
   '<small>'+esc(provider?.name||'Anbieter')+' · '+esc(account.currency)+'</small>'+(account.cashTerms?cashTermsAccountHint(account,esc,asOf):'<span class="liquidity-status liquidity-unknown">Nicht bestätigt</span><span class="liquidity-note">Verfügbarkeit noch nicht angegeben</span>')+
   '<small>'+esc(amount==null?'Guthaben nicht eindeutig erfasst':amount.replace('.',',')+' '+account.currency+' erfasst')+'</small></div>'+
   '<button type="button" class="link-button" data-action="edit-account" data-id="'+esc(account.id)+'" aria-label="Liquidität von '+esc(account.name)+' bearbeiten">Bearbeiten</button></div>';
 });
 return start+'<small>'+accounts.length+' Konten</small></summary>'+
  '<p class="small-help">'+counts.free+' frei verfügbar · '+counts.bound+' gebunden · '+counts.unknown+' nicht bestätigt. Guthaben in Kontowährung; keine zusätzlichen Vermögenswerte.</p>'+
  markup.slice(0,5).join('')+(markup.length>5?'<details class="advanced-apis"><summary>Weitere '+(markup.length-5)+' Konten</summary>'+markup.slice(5).join('')+'</details>':'')+'</details>';
}
export function bindMaturityDayChange(refresh){
 let timer,listeners,displayedDay;
 const stop=()=>clearTimeout(timer);
 const update=()=>{
  stop();
  if(document.visibilityState!=='visible')return;
  // The next local midnight can be less or more than 24 hours away.
  const midnight=new Date(),today=localToday();
  midnight.setHours(24,0,0,0);
  if(displayedDay!==today){displayedDay=today;refresh();}
  if(listeners)timer=setTimeout(update,Math.max(1,midnight.getTime()-Date.now()));
 };
 // Both the dates view and the opt-in dashboard use the same local-day clock.
 return enabled=>{
  if(Boolean(listeners)===Boolean(enabled))return;
  if(!enabled){
   stop();
   listeners.abort();
   listeners=null;
   return;
  }
  displayedDay=localToday();
  listeners=new AbortController();
  const {signal}=listeners;
  document.addEventListener('visibilitychange',update,{signal});
  window.addEventListener('focus',update,{signal});
  window.addEventListener('pageshow',update,{signal});
  window.addEventListener('pagehide',stop,{signal});
  update();
 };
}

// Browser preferences only. A stale skip must never turn an opt-out back on.
export const HOLDINGS_REMINDER_KEY='foliolab-open-holdings-reminder';
export const HOLDINGS_SKIP_KEY='foliolab-open-holdings-skip';
export function saveHoldingsReminder(action,today=localToday()){
 if(action==='off'){
  localStorage.removeItem(HOLDINGS_REMINDER_KEY);
  localStorage.removeItem(HOLDINGS_SKIP_KEY);
 }else if(action==='on'){
  localStorage.removeItem(HOLDINGS_SKIP_KEY);
  localStorage.setItem(HOLDINGS_REMINDER_KEY,today);
 }else if(action==='skip'&&localStorage.getItem(HOLDINGS_REMINDER_KEY)){
  localStorage.setItem(HOLDINGS_SKIP_KEY,today);
 }
}

export function holdingsReminder(model,today=localToday()){
 const off={enabled:false,due:false};
 let start,skip;
 try{
  start=localStorage.getItem(HOLDINGS_REMINDER_KEY);
  skip=localStorage.getItem(HOLDINGS_SKIP_KEY);
 }catch{return off;}
 if(!validCalendarDate(start)||start>today||skip!==null&&(!validCalendarDate(skip)||skip<start||skip>today))return off;
 if(!model.positions.length)return {enabled:true,due:false};
 // A partial confirmation dates only the evidenced rows. Never infer a
 // portfolio-wide review from a price refresh, journal event or snapshot.
 let latest=null;
 const consider=day=>{
  if(validCalendarDate(day)&&day<=today&&(!latest||day>latest))latest=day;
 };
 for(const row of model.holdingObservations||[])consider(row.asOf);
 for(const row of model.openingPositions)if(row.setupObservation===true)consider(row.asOf);
 for(const p of model.positions)consider(p.depotStatement?.date);
 // Use local calendar labels, clamping the day to the next month's end.
 const anchor=latest||start;
 const date=new Date((skip&&skip>anchor?skip:anchor)+'T00:00:00Z');
 const day=date.getUTCDate();
 date.setUTCMonth(date.getUTCMonth()+2,0);
 date.setUTCDate(Math.min(day,date.getUTCDate()));
 const next=date.toISOString().slice(0,10);
 return {enabled:true,latest,next,due:next<=today};
}

export const MATURITY_REMINDER_KEY='foliolab-open-maturity-reminder-v1';
const reminderMark=(action,day)=>action==='done'?'done':action==='later'?day:null;
const activeMark=(mark,day)=>mark==='done'||mark===day?mark:null;
const reminderNote=mark=>mark==='done'?'Erinnerung erledigt':mark?'Bis morgen verschoben':'';
export function readMaturityPreference(){
 try{
  const value=JSON.parse(localStorage.getItem(MATURITY_REMINDER_KEY));
  if([0,7,14,30].includes(value?.lead)&&value.marks&&typeof value.marks==='object'&&!Array.isArray(value.marks))return value;
 }catch{}
 return {lead:null,marks:{}};
}

// Keep only local display choices for current contracts. Never persist a second schedule.
export function saveMaturityPreference(model,lead,key,action,asOf=localToday()){
 if(lead===null){localStorage.removeItem(MATURITY_REMINDER_KEY);return;}
 const previous=readMaturityPreference(),marks={};
 if(key&&previous.lead!==lead)return; // A stale row cannot re-enable another tab’s disabled reminders.
 for(const row of maturityRows(model,asOf,previous)){
  if(key===row.key&&row.due){
   const mark=reminderMark(action,asOf);
   if(mark)marks[key]=mark;
  }else if(row.mark)marks[row.key]=row.mark;
 }
 localStorage.setItem(MATURITY_REMINDER_KEY,JSON.stringify({lead,marks}));
}

function maturityRows(model,asOf,{lead=null,marks={}}={}){
 // UTC day numbers compare local calendar labels without a DST offset.
 const limit=Date.parse(asOf)+lead*86400000;
 const rows=[],names=new Map();
 for(const account of model.accounts){
  if(!account.cashTerms?.fixedTerm)continue;
  const {maturityDate,reason}=accountLiquidity(account,asOf);
  if(!maturityDate||reason==='future-confirmation')continue;
  const provider=model.providers.find(p=>p.id===account.providerId)?.name||'Anbieter';
  const label=provider+' · '+account.name;
  const number=(names.get(label)||0)+1;
  names.set(label,number);
  const key=JSON.stringify([account.id,maturityDate]),mark=marks[key];
  rows.push({account,provider,number,date:maturityDate,past:maturityDate<asOf,key,
   due:lead!==null&&Date.parse(maturityDate)<=limit,mark:activeMark(mark,asOf)});
 }
 // Nearest active dates first, then the most recently elapsed dates.
 return rows.sort((a,b)=>a.past!==b.past?Number(a.past)-Number(b.past):
  a.past?b.date.localeCompare(a.date):a.date.localeCompare(b.date));
}

const maturityName=({account,number})=>account.name+(number>1?' ('+number+')':'');
export function nextMaturityReminder(model,preference,asOf=localToday()){
 if(preference.lead===null)return '';
 const rows=maturityRows(model,asOf,preference).filter(row=>row.due&&!row.mark);
 const row=rows.find(r=>r.date===asOf)||rows.find(r=>r.past)||rows[0];
 if(!row)return '';
 const when=row.past?'Fälligkeit verstrichen am ':row.date===asOf?'Heute fällig · ':'Fällig am ';
 return 'Festgeld · '+row.provider+' · '+maturityName(row)+' · '+when+dateLabel(row.date)+' · Termine öffnen';
}

function reminderActions(row,esc,label,extra=''){
 if(!row.due&&!extra)return '';
 const button=(action,label)=>'<button type="button" class="btn outline" data-remind="'+action+'">'+label+'</button>';
 const actions=!row.due?'':row.mark?button('reset',row.mark==='done'?'Wieder aktivieren':'Heute anzeigen'):
  button('later','Morgen erinnern')+button('done','Erledigt');
 return '<div class="button-row" role="group" aria-label="Erinnerung für '+esc(label+' · '+dateLabel(row.date))+'" data-reminder-key="'+esc(row.key)+'">'+actions+extra+'</div>';
}

export function renderMaturityDates(model,esc,asOf=localToday(),preference){
 const rows=maturityRows(model,asOf,preference);
 if(!rows.length)return '';
 return '<h2>Festgeld-Fälligkeiten</h2><p class="small-help">Eine Fälligkeit bestätigt weder die Auszahlung noch die Verfügbarkeit des Guthabens.</p>'+
  rows.map(row=>{
   const {account,provider,date,past,mark}=row;
   const note=reminderNote(mark);
   const status=past?'Verstrichen':date===asOf?'Heute fällig':'Bevorstehend';
   return '<div class="cash-term-row" data-maturity-account="'+esc(account.id)+'">'+
    '<div><strong>'+esc(maturityName(row))+'</strong><small>'+esc(provider)+'</small></div>'+
    '<div><time datetime="'+date+'">'+dateLabel(date)+'</time><small>'+status+'</small>'+(note?'<small>'+note+'</small>':'')+'</div>'+reminderActions(row,esc,maturityName(row)+' · '+provider)+'</div>';
  }).join('');
}

// One-off browser preferences. No account references, journal links or inferred dates.
export const CHECK_DATES_KEY='foliolab-open-check-dates-v1';
export const checkKinds={savings:'Sparplanausführung',interest:'Zinsgutschrift',staking:'Staking-Freigabe'};
function validCheck(row){
 return typeof row?.key==='string'&&/^[a-zA-Z0-9-]+$/.test(row.key)&&
  typeof row.kind==='string'&&Object.hasOwn(checkKinds,row.kind)&&validCalendarDate(row.date)&&
  (row.mark===null||row.mark==='done'||validCalendarDate(row.mark)&&row.mark>=row.date);
}
function storedChecks(){
 const rows=JSON.parse(localStorage.getItem(CHECK_DATES_KEY)??'[]');
 if(!Array.isArray(rows)||!rows.every(validCheck)||new Set(rows.map(r=>r.key)).size!==rows.length)throw Error('Ungültige Prüftermine');
 return rows;
}
export function readCheckDates(today=localToday()){
 try{
  const counts=new Map();
  return storedChecks().map(row=>{
   const group=row.kind+row.date,number=(counts.get(group)||0)+1;
   counts.set(group,number);
   return {...row,label:checkKinds[row.kind]+(number>1?' ('+number+')':''),
    due:row.date<=today,mark:activeMark(row.mark,today)};
  }).sort((a,b)=>Number(!!a.mark)-Number(!!b.mark)||a.date.localeCompare(b.date));
 }catch{return [];}
}
// The caller holds PortfolioStorage.withLocalLock through the entire read/modify/write.
export function saveCheckDateLocked(action,{key,kind,date,previous},today=localToday()){
 const rows=storedChecks(),index=rows.findIndex(r=>r.key===key),row=rows[index];
 if(action==='add'){
  if(row)return false;
  rows.push({key,kind,date,mark:null});
 }else{
  // Compare with what was displayed, including the decision on that specific reminder.
  if(!row||previous?.key!==key||previous.date!==row.date||previous.kind!==row.kind||
   previous.mark!==activeMark(row.mark,today))return false;
  if(action==='remove')rows.splice(index,1);
  else if(action==='edit'){
   if(row.date!==date||row.kind!==kind)rows[index]={key,kind,date,mark:null};
  }else if(row.date<=today&&['done','later','reset'].includes(action))row.mark=reminderMark(action,today);
  else return false;
 }
 if(!rows.every(validCheck))return false;
 if(rows.length)localStorage.setItem(CHECK_DATES_KEY,JSON.stringify(rows));
 else localStorage.removeItem(CHECK_DATES_KEY);
 return true;
}
export function renderCheckDates(rows,esc,today=localToday()){
 return rows.map(row=>{
  const status=reminderNote(row.mark)||(row.date===today?'Heute prüfen':row.due?'Prüfung offen':'Vorgemerkt');
  const edit='<button type="button" class="btn outline" data-remind="edit">Ändern</button>';
  return '<div class="cash-term-row"><div><strong>'+esc(row.label)+'</strong></div>'+
   '<div><time datetime="'+row.date+'">'+dateLabel(row.date)+'</time><small>'+status+'</small></div>'+
   reminderActions(row,esc,row.label,edit)+'</div>';
 }).join('');
}
export function cashTermsFormMarkup(terms,esc,options){
 const t=terms||{status:'unknown',fixedTerm:false,outcome:'unconfirmed'};
 return '<details class="advanced-apis" id="cashTermsDisclosure"><summary>Liquidität und Festgeld · optional</summary>'+
  '<label class="csv-skip"><input type="checkbox" name="cashTermsEnabled" id="cashTermsEnabled"'+(terms?' checked':'')+'> Liquiditätsinformationen ergänzen</label>'+
  '<div id="cashTermsFields"><label class="field"><span>Verfügbarkeit laut deiner Angabe</span><select name="liquidityStatus" id="liquidityStatus">'+options(Object.entries(LIQUIDITY_LABELS),t.status)+'</select></label>'+
  '<label class="csv-skip"><input type="checkbox" name="fixedTerm" id="fixedTerm"'+(t.fixedTerm?' checked':'')+'> Festgeld mit Vertragslaufzeit</label>'+
  '<div id="fixedTermFields"><div class="field-row"><label class="field"><span>Vertragsbeginn · optional</span><input type="date" name="termStartDate" id="termStartDate" value="'+esc(t.startDate||'')+'"></label>'+
  '<label class="field"><span>Vereinbarte Fälligkeit · optional</span><input type="date" name="termMaturityDate" id="termMaturityDate" value="'+esc(t.maturityDate||'')+'"></label></div>'+
  '<label class="field"><span>Auszahlung oder Wiederanlage</span><select name="termOutcome" id="termOutcome">'+options([['unconfirmed','Noch nicht bestätigt'],['paid-out','Auszahlung anhand Beleg bestätigen'],['renewed','Wiederanlage anhand Beleg bestätigen']],t.outcome)+'</select></label>'+
  '<p class="small-help">Eine Fälligkeit bestätigt keine Auszahlung. Diese Angaben ändern weder Guthaben noch Buchungen; prüfe den tatsächlichen Kontostand gesondert.</p>'+
  '<div id="termConfirmationFields"><label class="field"><span>Tatsächliches Datum der Auszahlung oder Wiederanlage</span><input type="date" name="termOutcomeDate" id="termOutcomeDate" max="'+localToday()+'" value="'+esc(t.outcomeDate||'')+'"></label>'+
  '<label class="field"><span>Belegverweis</span><input name="termEvidence" id="termEvidence" maxlength="160" value="'+esc(t.evidence||'')+'" placeholder="z. B. Abrechnung vom 25.10.2026"><small>Bezeichnung deines Belegs; kein Upload und keine Bank-Zugangsdaten.</small></label>'+
  '<label class="field" id="termRenewalWrap"><span>Neue Fälligkeit nach Wiederanlage · optional</span><input type="date" name="termRenewalMaturityDate" id="termRenewalMaturityDate" value="'+esc(t.renewalMaturityDate||'')+'"></label>'+
  '<label class="csv-skip"><input type="checkbox" name="termEvidenceConfirmed" id="termEvidenceConfirmed"> Auszahlung oder Wiederanlage anhand meines Belegs geprüft</label></div></div></div></details>';
}
export function bindCashTermsForm(root){
 const get=id=>root.querySelector('#'+id);
 const sync=()=>{
  const enabled=get('cashTermsEnabled').checked,fixed=enabled&&get('fixedTerm').checked,outcome=get('termOutcome').value;
  get('cashTermsFields').hidden=!enabled;get('fixedTermFields').hidden=!fixed;
  get('termConfirmationFields').hidden=!fixed||outcome==='unconfirmed';
  get('termRenewalWrap').hidden=outcome!=='renewed';
  for(const input of get('cashTermsFields').querySelectorAll('input,select'))input.disabled=!enabled;
  for(const input of get('fixedTermFields').querySelectorAll('input,select'))input.disabled=!fixed;
  for(const input of get('termConfirmationFields').querySelectorAll('input'))input.disabled=!fixed||outcome==='unconfirmed';
  get('termRenewalMaturityDate').disabled=!fixed||outcome!=='renewed';
  const status=get('liquidityStatus');
  status.querySelector('[value="free"]').disabled=fixed&&outcome!=='paid-out';
  status.querySelector('[value="bound"]').disabled=fixed&&outcome==='paid-out';
  if(status.selectedOptions[0]?.disabled)status.value='unknown';
 };
 // WebKit can retain a stale :invalid state after a complete date is
 // cleared. Reapply the empty date only if every validity flag is clear.
 for(const id of ['termStartDate','termMaturityDate']){
  const field=get(id);
  field.addEventListener('input',()=>{
   if(!field.value&&field.validity.valid&&field.matches(':invalid'))field.value='';
  });
 }
 for(const id of ['cashTermsEnabled','fixedTerm','termOutcome'])get(id).addEventListener('change',sync);
 sync();
}

export function isCashAccount(account){
 return account?.type==='checking'||account?.type==='savings';
}

/** Presentation-only 1:1 cash account. Never merge or rename persisted entities. */
export function simpleCashHolding(account,positions=[]){
 if(!isCashAccount(account)||positions.length!==1)return null;
 const p=positions[0];
 return p.accountId===account.id&&p.kind==='cash'&&p.currency===account.currency&&String(p.priceExact??p.price)==='1'&&
  (!p.economicRole||p.economicRole==='standard')&&(!p.valuationMode||p.valuationMode==='included')&&
  !p.representedByPositionId&&!p.wallet?.enabled?p:null;
}
