import {annualAttribution,annualBasisDifference} from './annual-attribution.js';
import {bookingTypeLabel} from './transactions.js';
import {bookedAnnualOverview,incomePeriods} from './booking-insights.js';
import {escapeHTML as esc,money} from './model.js';
import {linkedDetailAnchor} from './section-views.js';
const labels={dividend:'Dividende',interest:'Zinsen',reward:'Staking-Ertrag',fee:'Gebühr / Handelskosten',tax:'Erfasste Steuer'};
const monthLabel=new Intl.DateTimeFormat('de-AT',{month:'long',year:'numeric',timeZone:'UTC'});
function incomeTrend(records,monthly){
 const periods=incomePeriods(records,monthly);
 if(!periods.length)return '<p class="small-help">Keine laufenden Erträge für diese Auswahl erfasst.</p>';
 const maximum=periods.reduce((max,b)=>Math.max(max,Number(b.total??0)),0);
 return '<details class="analysis-disclosure"><summary>Erträge nach '+(monthly?'Monat':'Jahr')+'</summary><p class="small-help">Erfasste Erträge vor separat gebuchten Abzügen. Zeiträume ohne Ertragsbeleg werden ausgelassen.</p><ul class="income-periods">'+periods.map(b=>{
  const label=monthly?monthLabel.format(new Date(b.period+'-01T00:00:00Z')):b.period;
  const amount=b.total===null?'Offen · '+b.missing+' ohne EUR-Beleg'+(b.known!=='0'?' · '+money(Number(b.known))+' belegt':''):money(Number(b.total));
  const bar=b.total!==null&&maximum>0?'<meter min="0" max="'+maximum+'" value="'+Number(b.total)+'" aria-hidden="true"></meter>':'';
  return '<li><span>'+esc(label)+'</span><strong>'+esc(amount)+'</strong>'+bar+'</li>';
 }).join('')+'</ul></details>';
}
const displayAmount=value=>value===null?'Offen':money(Number(value));
const displayMetric=metric=>metric.total===null&&metric.known!=='0'
 ?'Offen · '+displayAmount(metric.known)+' belegt':displayAmount(metric.total);
function annualEvidenceLinks(model){
 const bookingsByJournal=new Map(), bookingIds=new Set(), duplicateBookings=new Set(), journals=new Map();
 for(const booking of model.bookings){
  const id=booking.journalEntryId??booking.id,list=bookingsByJournal.get(id)??[];
  list.push(booking);bookingsByJournal.set(id,list);
  if(bookingIds.has(booking.id))duplicateBookings.add(booking.id);
  bookingIds.add(booking.id);
 }
 for(const entry of model.journalEntries)journals.set(entry.id,journals.has(entry.id)?null:entry);
 function link(record){
  const entry=journals.get(record.journalId),matches=bookingsByJournal.get(record.journalId)??[];
  const [booking]=matches;
  const explain=message=>'<p class="small-help">'+message+'</p>';
  if(!journals.has(record.journalId))return explain('Der Journalbeleg fehlt.');
  if(!entry||matches.length>1||duplicateBookings.has(booking?.id))
   return explain('Der Journalbeleg ist keiner Buchung eindeutig zugeordnet.');
  if(!booking?.id)return explain('Zum Journalbeleg fehlt eine verknüpfte Buchung.');
  if(entry.date!==record.date||booking.date!==entry.date||booking.type!==entry.type||
   (record.bookingIds&&(record.bookingIds.length!==1||record.bookingIds[0]!==booking.id))||
   !entry.postings.some(post=>post.positionId===booking.positionId)||
   (record.postingId&&entry.postings.filter(post=>post.id===record.postingId).length!==1))
   return explain('Die Buchungsreferenz stimmt mit dem aktuellen Journalbeleg nicht überein.');
  return '<p>'+linkedDetailAnchor('booking',booking.id,'Buchung im Journal')+'</p>';
 }
 return {bookingsByJournal,link};
}

export function compareAnnualInput({target}){
 if(!target.matches('[data-basis-reference]'))return;
 target.closest('label').nextElementSibling.textContent=annualBasisDifference(target.value,target.dataset.basisReference||null);
}

function basisMarkup(reports,positions,links,facts,limit){
 if(!reports.length)return '';
 const amount=value=>value==null?'Offen':value.replace('.',',')+' EUR';
 const reference=(label,basis)=>'<label class="field"><span>'+label+' laut Bericht (EUR)</span>'+
  '<input inputmode="decimal" autocomplete="off" maxlength="49" data-basis-reference="'+esc(basis??'')+'"></label>'+
  '<output aria-label="Differenz für '+label+'"></output>';
 const items=reports.slice(0,limit).map(r=>{
  const position=positions.get(r.positionId);
  const rows=[['Positions-ID',r.positionId],['Stück zu Beginn',r.openingQuantity??'Offen'],['Basis zu Beginn',amount(r.opening)],
   ['Zugänge',amount(r.accessions)],['Verkäufe (Basis)',amount(r.sales)],['Übrige Abgänge',amount(r.exits)],
   ['Stück am Ende',r.closingQuantity??'Offen'],['Basis am Ende',amount(r.closing)],['Offene Rechendifferenz',amount(r.residual)],
   ['Realisiert nach Handelskosten',amount(r.realized)]];
  const records=r.movements.slice(0,limit).map(e=>{
   const data=[['Journal-ID',e.journalId],['Posting-ID',e.postingId],['Stückänderung',e.quantity]];
   if(e.kind==='revision')data.push(['Korrektur','Periodenzuordnung offen']);
   else if(e.kind==='split')data.push(['Umstellung','Ohne Basiszugang']);
   else data.push(['Bewegte Basis',amount(e.basis)]);
   if(Object.hasOwn(e,'bookEUR')){
    data.push(['Handelsposten vor Abzügen',amount(e.bookEUR)]);
    if(position?.currency!=='EUR')data.push(['Gebuchter Wechselkurs',e.fx?[e.fx.rate,e.fx.date,e.fx.source].filter(Boolean).join(' · '):'Offen']);
   }
   if(e.kind==='sell')data.push(['Erlös nach Abzügen',amount(e.proceeds)]);
   for(const charge of e.charges)data.push([labels[charge.role],amount(charge.amount)+' · '+charge.id]);
   return '<li>'+esc(bookingTypeLabel({type:e.type})+' · '+e.date+' · '+e.quantity)+facts(data)+links.link(e)+'</li>';
  }).join('');
  return '<details class="annual-record"><summary>'+esc(position?.name??r.positionId)+
   ' · '+esc(position?.isin||r.positionId)+'</summary>'+facts(rows)+
   reference('Anfangsbasis',r.opening)+reference('Endbasis',r.closing)+
   (records?'<ol>'+records+'</ol>':'<p>Keine FIFO-Bewegung im Zeitraum.</p>')+'</details>';
 }).join('');
 return '<details id="annualPositions"><summary>Basis je Position ('+reports.length+')</summary>'+
  '<p class="small-help">Anfang plus Zugänge abzüglich Verkäufe und übriger Abgänge ergibt die Endbasis. Handelskosten sind bereits berücksichtigt. Vergleich optional: Bericht minus FIFO. Eingaben verfallen bei neuer Anzeige. Keine steuerliche Freigabe.</p>'+
  items+(reports.length>limit||reports.some(r=>r.movements.length>limit)?
   '<button type="button" class="btn outline" data-action="more-annual-positions">Weitere Positionen und Bewegungen anzeigen</button>':'')+'</details>';
}

function attributionMarkup(model,filters,report,limit,links){
 const result=annualAttribution(model,filters,report.allRecords);
 if(!result)return '<p class="small-help">Für die Portfolioauswertung ein Kalenderjahr und ein Depot auswählen.</p>';
 const groups=[
  ['FIFO-Kostenbasis',[
   ['Anfangskostenbasis',displayMetric(result.opening)],['Zugänge',displayMetric(result.accessions)],
   ['Verbrauchte FIFO-Basis aus Verkäufen',displayMetric(result.sales)],['Andere Abgänge',displayMetric(result.exits)],
   ['Restkostenbasis',displayMetric(result.closing)],['Differenz der Kostenbasis',displayAmount(result.basisResidual)],
  ]],
  ['Ergebniszuordnung',[
   ['Realisiertes FIFO-Ergebnis nach Handelskosten',displayMetric(result.realized)],
   ['Unrealisiert zu Jahresbeginn',displayAmount(result.unrealizedStart)],['Unrealisiert zu Jahresende',displayAmount(result.unrealizedEnd)],
   ['Veränderung unrealisiert',displayAmount(result.unrealizedChange)],
   ['Unrealisierter Jahresbeitrag nach Überträgen',displayAmount(result.unrealizedContribution)],
   ['Gebuchte laufende Erträge',displayMetric(result.income)],['Separat gebuchte Gebühren und Steuern',displayMetric(result.charges)],
   ['Zugeordnetes Jahresergebnis',displayAmount(result.attributed)],
  ]],
  ['Ergebnisüberleitung',[
   ['Vermögen zu Jahresbeginn',displayMetric(result.openingValue)],['Kapitalflüsse über die Depotgrenze',displayMetric(result.flows)],
   ['Vermögen zu Jahresende',displayMetric(result.closingValue)],['Jahresergebnis aus Vermögen und Flüssen',displayAmount(result.bridgeResult)],
   ['Ungeklärte Ergebnisdifferenz',displayAmount(result.residual)],
  ]],
 ];
 const facts=rows=>'<dl class="holding-facts">'+rows.map(([label,value])=>'<div><dt>'+esc(label)+'</dt><dd>'+esc(value)+'</dd></div>').join('')+'</dl>';
 const positions=new Map(model.positions.map(p=>[p.id,p]));
 const postings=[...result.events,...result.incomeEvidence].sort((a,b)=>a.date.localeCompare(b.date));
 const evidence=postings.slice(0,limit).map(e=>{
  const label=e.type?bookingTypeLabel({type:e.type}):labels[e.kind];
  const name=positions.get(e.positionId)?.name??e.positionId;
  const fields=[['Journal-ID',e.journalId],['Posting-ID',e.postingId],
   ['Buchungs-ID',(links.bookingsByJournal.get(e.journalId)?.map(booking=>booking.id)??e.bookingIds??[]).join(', ')]];
  if(e.type&&!['revision','split'].includes(e.kind))fields.push(['FIFO-Basis',displayAmount(e.basis)]);
  if(e.kind==='sell')fields.push(['Nettoerlös',displayAmount(e.proceeds)]);
  if(Object.hasOwn(e,'flowEUR'))fields.push(['Kapitalfluss über die Depotgrenze',displayAmount(e.flowEUR)]);
  if(Object.hasOwn(e,'evidencedEUR'))fields.push(['Gebuchter EUR-Betrag',displayAmount(e.evidencedEUR)]);
  const openBasis=e.type&&!['revision','split'].includes(e.kind)&&e.basis===null;
  const openFee=e.kind==='fee'&&e.evidencedEUR===null;
  return '<details class="annual-record"><summary>'+esc([e.date,label,name].filter(Boolean).join(' · '))+'</summary>'+facts(fields.filter(([,v])=>v))+(openBasis||openFee?links.link(e):'')+'</details>';
 }).join('');
 const scope=(result.settlementNames.length?' · Verrechnung: '+result.settlementNames.join(', '):'')+
  (result.sharedCash?' · Gemeinschaftlich genutztes Verrechnungsguthaben liegt außerhalb der Depotgrenze.':'');
 const issues=result.issues.length?'<details><summary>Offene Belege und Differenzen ('+result.issues.length+')</summary><ul>'+result.issues.map(issue=>'<li>'+esc(issue)+'</li>').join('')+'</ul></details>':'';
 return '<details class="analysis-disclosure" id="annualAttribution"><summary>Portfolioauswertung '+esc(filters.year)+'</summary>'+
  '<p class="small-help">'+esc(result.start+' bis '+result.end+scope)+'</p>'+
  groups.map(([title,rows])=>'<section><h4>'+title+'</h4>'+facts(rows)+'</section>').join('')+issues+
  (evidence?'<details id="annualFifoRecords"><summary>Einzelbelege zur Portfolioauswertung ('+postings.length+')</summary>'+evidence+
   (postings.length>limit?'<button type="button" class="btn outline" data-action="more-fifo-lines">Weitere Belege anzeigen</button>':'')+'</details>':'')+
  basisMarkup(result.positionReports,positions,links,facts,limit)+'</details>';
}

export function annualOverviewMarkup(model,filters={},limit=100,report=bookedAnnualOverview(model,filters)){
 const year=String(filters.year||''),account=filters.accountId||'';
 const coverage=new Map();
 for(const link of model.csvSourceState?.links??[]){
  if(link.complete!==true||!link.coverage||!model.accounts.some(a=>a.id===link.accountId))continue;
  const {from,to}=link.coverage;
  coverage.set(JSON.stringify([link.accountId,link.scope,link.view,from,to]),link);
 }
 const selectedCoverage=[...coverage.values()].filter(link=>
  (!account||link.accountId===account)&&(!year||link.coverage.from<=year+'-12-31'&&link.coverage.to>=year+'-01-01'));
 const sourceCoverage=selectedCoverage.length?'<details class="analysis-disclosure" id="annualSourceCoverage"><summary>Bestätigte CSV-Exportzeiträume ('+selectedCoverage.length+')</summary>'+
  '<p class="small-help">Beim Import als vollständig bestätigte Exportzeiträume der jeweiligen Quellsicht. Die Bestätigung gilt für diese Quelle und ihren gespeicherten Zeitraum. Die Abdeckung des gesamten Kontos und eine steuerliche Vollständigkeit bleiben offen.</p>'+
  selectedCoverage.map(link=>{
   const a=model.accounts.find(a=>a.id===link.accountId),provider=model.providers.find(p=>p.id===a.providerId);
   return '<details class="annual-record"><summary>'+esc(a.name+' · '+(provider?.name||'Anbieter unbekannt')+' · '+link.coverage.from+' bis '+link.coverage.to)+
    '</summary><dl class="holding-facts"><div><dt>Quellsicht-ID</dt><dd>'+esc(link.view)+'</dd></div></dl></details>';
  }).join('')+'</details>':'';
 const evidenceYears=[...report.years,...model.journalEntries.map(e=>e.date?.slice(0,4)),
  ...[...coverage.values()].flatMap(link=>[link.coverage.from.slice(0,4),link.coverage.to.slice(0,4)]),
  ...(model.openingPositions??[]).map(o=>o.asOf?.slice(0,4)),...model.bookings.map(b=>b.date?.slice(0,4))]
  .filter(y=>/^\d{4}$/.test(y)).sort();
 const years=new Set(evidenceYears),firstYear=Number(evidenceYears[0]),thisYear=new Date().getFullYear();
 for(let y=Math.max(firstYear,thisYear-100);y<=thisYear;y++)years.add(String(y));
 const select=(id,title,items,value)=>'<label class="field"><span>'+title+'</span><select id="'+id+'">'+items.map(([id,name])=>'<option value="'+esc(id)+'"'+(id===value?' selected':'')+'>'+esc(name)+'</option>').join('')+'</select></label>';
 const filtersHTML='<div class="income-filters">'+select('incomeYear','Jahr',[['','Alle Jahre'],...[...years].sort().reverse().map(y=>[y,y])],year)+select('incomeAccount','Konto',[['','Alle Konten'],...model.accounts.map(a=>[a.id,a.name+' · '+(model.providers.find(p=>p.id===a.providerId)?.name||'Anbieter unbekannt')]),['__unknown','Konto nicht zugeordnet']],account)+'</div>'+((year||account)?'<button type="button" class="btn light" data-action="reset-income-filters">Filter zurücksetzen</button>':'');
 const metrics=[['Dividenden',report.totals.dividend],['Zinsen',report.totals.interest],['Gebühren inkl. Handelskosten',report.totals.fee],['Erfasste Steuern',report.totals.tax],['Saldo erfasster Erträge und Abzüge',report.netExactEUR,report.unavailable>0]];
 const missingKinds=new Set(report.records.filter(r=>r.amountExactEUR===null).map(r=>r.kind));
 for(const [index,kind] of ['dividend','interest','fee','tax'].entries())metrics[index].push(missingKinds.has(kind));
 if(report.totals.reward!==undefined)metrics.splice(2,0,['Staking-Erträge',report.totals.reward,missingKinds.has('reward')]);
 const totals='<dl class="income-totals">'+metrics.map(([label,value,open])=>'<div><dt>'+esc(label)+'</dt><dd>'+(open?'Betrag offen'+(value!=='0'?' · '+money(Number(value))+' belegt':''):money(Number(value)))+'</dd></div>').join('')+'</dl><p class="small-help" role="status">'+(report.unavailable?report.unavailable+' Einzelposten ohne eindeutigen EUR-Betrag bleiben offen und sind nicht als null eingerechnet.':'Keine Betragslücken in den angezeigten Einzelposten.')+'</p>';
 const links=annualEvidenceLinks(model);
 const rows=report.records.slice(0,limit).map(r=>{
  const a=model.accounts.find(a=>a.id===r.accountId),provider=model.providers.find(p=>p.id===a?.providerId),fields=[['Konto',a?a.name+' · '+(provider?.name||'Anbieter unbekannt'):'Konto nicht zugeordnet'],['Gespeicherter EUR-Betrag',r.amountExactEUR??'Unbekannt'],['Herkunft',r.source==='journal'?'Journalposten':r.source==='journal-gap'?'Fehlender Kosten-/Ertragsbeleg':'Buchung ohne Journal'],['Buchungs-ID',r.bookingIds.join(', ')],['Journal-ID',r.journalId],['Posting-ID',r.postingId],['Notiz / Referenz',r.note]];
  return '<details class="annual-record"><summary>'+esc(r.date)+' · '+esc(labels[r.kind])+' · <strong>'+(r.amountExactEUR===null?'Betrag unbekannt':money(Number(r.amountExactEUR)))+'</strong></summary><dl class="holding-facts">'+fields.filter(([,v])=>v).map(([label,value])=>'<div><dt>'+esc(label)+'</dt><dd>'+esc(value)+'</dd></div>').join('')+'</dl>'+(r.kind==='fee'&&r.amountExactEUR===null?links.link(r):'')+'</details>';
 }).join('');
 return filtersHTML+totals+sourceCoverage+incomeTrend(report.records,Boolean(year))+attributionMarkup(model,{year,accountId:account},report,limit,links)+'<p class="small-help">Die Übersicht ersetzt keine Steuerbescheinigung.</p><details class="advanced-apis" id="incomeRecords"><summary>Einzelposten ('+report.records.length+')</summary>'+(rows||'<p class="small-help">Keine Einzelposten für diese Auswahl.</p>')+(report.records.length>limit?'<button type="button" class="btn outline" data-action="more-income-lines">Weitere Einzelposten anzeigen</button>':'')+'</details>';
}
