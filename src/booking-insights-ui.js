import {bookedAnnualOverview,incomePeriods} from './booking-insights.js';
import {escapeHTML as esc,money} from './model.js';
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
export function annualOverviewMarkup(model,filters={},limit=100,report=bookedAnnualOverview(model,filters)){
 const year=String(filters.year||''),account=filters.accountId||'';
 const select=(id,title,items,value)=>'<label class="field"><span>'+title+'</span><select id="'+id+'">'+items.map(([id,name])=>'<option value="'+esc(id)+'"'+(id===value?' selected':'')+'>'+esc(name)+'</option>').join('')+'</select></label>';
 const filtersHTML='<div class="income-filters">'+select('incomeYear','Jahr',[['','Alle Jahre'],...report.years.map(y=>[y,y])],year)+select('incomeAccount','Konto',[['','Alle Konten'],...model.accounts.map(a=>[a.id,a.name+' · '+(model.providers.find(p=>p.id===a.providerId)?.name||'Anbieter unbekannt')]),['__unknown','Konto nicht zugeordnet']],account)+'</div>'+((year||account)?'<button type="button" class="btn light" data-action="reset-income-filters">Filter zurücksetzen</button>':'');
 const metrics=[['Dividenden',report.totals.dividend],['Zinsen',report.totals.interest],['Gebühren inkl. Handelskosten',report.totals.fee],['Erfasste Steuern',report.totals.tax],['Saldo erfasster Erträge und Abzüge'+(report.unavailable?' (unvollständig)':''),report.netExactEUR]];
 const missingKinds=new Set(report.records.filter(r=>r.amountExactEUR===null).map(r=>r.kind));
 for(const [index,kind] of ['dividend','interest','fee','tax'].entries())metrics[index].push(missingKinds.has(kind));
 if(report.totals.reward!==undefined)metrics.splice(2,0,['Staking-Erträge',report.totals.reward,missingKinds.has('reward')]);
 const totals='<dl class="income-totals">'+metrics.map(([label,value,open])=>'<div><dt>'+esc(label)+'</dt><dd>'+(open?'Betrag offen'+(Number(value)>0?' · '+money(Number(value))+' belegt':''):money(Number(value)))+'</dd></div>').join('')+'</dl><p class="small-help" role="status">'+(report.unavailable?report.unavailable+' Einzelposten ohne eindeutigen EUR-Betrag bleiben offen und sind nicht als null eingerechnet.':'Keine Betragslücken in den angezeigten Einzelposten.')+'</p>';
 const rows=report.records.slice(0,limit).map(r=>{
  const a=model.accounts.find(a=>a.id===r.accountId),provider=model.providers.find(p=>p.id===a?.providerId),fields=[['Konto',a?a.name+' · '+(provider?.name||'Anbieter unbekannt'):'Konto nicht zugeordnet'],['Gespeicherter EUR-Betrag',r.amountExactEUR??'Unbekannt'],['Herkunft',r.source==='journal'?'Journalposten':r.source==='journal-gap'?'Fehlender Kosten-/Ertragsbeleg':'Buchung ohne Journal'],['Buchungs-ID',r.bookingIds.join(', ')],['Journal-ID',r.journalId],['Posting-ID',r.postingId],['Notiz / Referenz',r.note]];
  return '<details class="annual-record"><summary>'+esc(r.date)+' · '+esc(labels[r.kind])+' · <strong>'+(r.amountExactEUR===null?'Betrag unbekannt':money(Number(r.amountExactEUR)))+'</strong></summary><dl class="holding-facts">'+fields.filter(([,v])=>v).map(([label,value])=>'<div><dt>'+esc(label)+'</dt><dd>'+esc(value)+'</dd></div>').join('')+'</dl></details>';
 }).join('');
 return filtersHTML+totals+incomeTrend(report.records,Boolean(year))+'<p class="small-help">Die Übersicht ersetzt keine Steuerbescheinigung.</p><details class="advanced-apis" id="incomeRecords"><summary>Einzelposten ('+report.records.length+')</summary>'+(rows||'<p class="small-help">Keine Einzelposten für diese Auswahl.</p>')+(report.records.length>limit?'<button type="button" class="btn outline" data-action="more-income-lines">Weitere Einzelposten anzeigen</button>':'')+'</details>';
}
