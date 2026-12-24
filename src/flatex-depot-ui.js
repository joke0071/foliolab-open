import {previewParsedDepot} from './flatex-depot-preview.js';
import {calendarDateLabel as date,exactQuantityLabel as quantity,euroFormatter} from './format.js';
import {drawInteractiveChart,attachChartInteractions} from './dashboard-ui.js';

import {inspectNativeFlatexSourceIdentities} from './import-identity.js';
import {validCalendarDate} from './transactions.js';
import {units} from './decimal.js';
import {localToday} from './cash-terms.js';

function render(target,report,esc){
 const {audit:a,days,error,value,result,percent,flow}=report;
 let html=a.start?'<p>Bewertung '+date(a.start)+' – '+date(a.end)+'</p>':'';
 if(a.last)html+='<p>Buchungen ab '+date(a.first)+' · Letzte Buchung '+date(a.last)+'</p>';
 if(a.rows)html+='<p>'+a.rows+' Zeilen · '+a.duplicates+' Überschneidungen · '+a.conflicts+' TA-Konflikte · '+a.outside+' außerhalb des Zeitraums</p>';
 if(!error){
  const money=n=>euroFormatter.format(n);
  html+='<h3>Depotwert · '+money(value)+'</h3><p>Vorläufige Schlussbewertung am '+date(a.end)+'. Kurszeitpunkt ungeprüft.</p>'+
   '<div class="chart-area" role="group" aria-label="Depotwert in Euro">'+
   drawInteractiveChart(days,{esc,money,dateLabel:date,edgeDates:true,preserveDates:new Set(days.map(d=>d.date))})+'</div>'+
   '<p><strong>Ergebnis · '+money(result)+'</strong><br>Vor separat belasteten Steuern und Gebühren</p>'+
   '<p><strong>Kumulierte Rendite · '+(percent===null?'nicht berechenbar (Vortageswert null)':percent.replace('.',',')+' %')+'</strong></p>'+
   '<p class="small-help">Näherung mit Tagesendflüssen. Käufe zählen positiv, Verkäufe negativ zum Ausführungskurs am Buchtag. Modellfluss insgesamt '+money(flow)+
   '. Das ist kein Bankumsatz. Ab Tag zwei wird der Tageswert abzüglich Tagesfluss durch den Vortageswert geteilt. Die Faktoren werden miteinander multipliziert.</p>';
 }
 if(a.balances.length)html+='<details class="advanced-apis" '+(error?'open':'')+'><summary>Stückabgleich · '+a.balances.length+' ISINs</summary>'+
  '<p>Abweichung = berechnete Menge minus Auszug. Anfang rückwärts, Ende vorwärts gerechnet.</p>'+
  a.balances.map(b=>'<p><strong>'+esc(b.isin)+'</strong><br>Anfang '+quantity(b.start)+' (Δ '+quantity(b.startDiff)+')<br>Ende '+quantity(b.end)+' (Δ '+quantity(b.endDiff)+')</p>').join('')+'</details>';
 if(a.groups.length)html+='<details class="advanced-apis" '+(a.groups.some(g=>!g.ok)?'open':'')+'><summary>Thesaurierungen · '+a.groups.length+' Prüfgruppen</summary>'+
  a.groups.map(g=>'<p>'+date(g.date)+' · '+esc(g.isin)+' · '+g.count+' Zeilen · '+(g.ok?'ausgeglichen':'Bestand prüfen')+'</p>').join('')+'</details>';
 target.innerHTML=html;
 if(days)attachChartInteractions(target);
}

// Match only a proven native source. Today's quantity or the planner's
// projected holding must never stand in for a dated independent statement.
export function depotReviewEvidence(model,documents){
 const scopes=new Set(inspectNativeFlatexSourceIdentities(documents).rows.map(row=>row.sourceId));
 const numbers=new Set(),isins=new Set();
 for(const doc of documents)for(const row of doc.rows){
  numbers.add(row.values.number);
  isins.add(row.values.isin);
 }
 const [sourceId]=scopes;
 if(!sourceId||scopes.size!==1||numbers.size!==1)
  throw Error('Depot oder Nummer wechselt oder fehlt. Für den Wertverlauf ein eindeutiges Depot wählen.');
 if(!isins.size||[...isins].some(id=>!/^[A-Z]{2}[A-Z0-9]{10}$/.test(id)))
  throw Error('ISIN im Depotexport prüfen.');
 const statements=model.positions.filter(p=>p.depotStatement?.sourceId===sourceId);
 const dates=new Set(statements.map(p=>p.depotStatement.date));
 const accounts=new Set(statements.map(p=>p.accountId));
 const unique=dates.size===1&&accounts.size===1;
 if(unique)for(const p of statements)isins.add(p.isin);
 const linked=new Set(model.bookings.filter(b=>b.importSource?.sourceId===sourceId).map(b=>b.positionId));
 const positions=model.positions.filter(p=>p.depotStatement?.sourceId===sourceId||linked.has(p.id));
 const entries=[...isins].sort().map(isin=>{
  const matches=positions.filter(p=>p.isin===isin&&p.currency==='EUR');
  const position=matches.length===1?matches[0]:null;
  const history=position&&model.priceHistories?.[position.id];
  const quotes=new Map();
  if(history?.currency==='EUR')for(const {date,total} of history.points)quotes.set(date,String(total));
  const mark=unique&&position?.depotStatement?.sourceId===sourceId?position.depotStatement:null;
  if(mark){
   if(quotes.has(mark.date)&&units(quotes.get(mark.date))!==units(mark.price))
    throw Error('Widersprüchliche EUR-Kurse für '+isin+' am '+mark.date+'. Angaben im Bestand prüfen.');
   quotes.set(mark.date,mark.price);
  }
  return {isin,mark,quotes};
 });
 return {entries,start:unique?[...dates][0]:''};
}

function number(value,label){
 const raw=value.trim();
 if(!/^\d+(?:[.,]\d+)?$/.test(raw))throw Error(label+' ohne Tausendertrennzeichen eingeben.');
 units(raw);
 return raw.replace(',','.');
}

export function depotOptions(start,end,entries,read){
 if(!validCalendarDate(start)||!validCalendarDate(end)||start>=end||end>localToday()||Date.parse(end)-Date.parse(start)>864000000000)
  throw Error('Beide belegten Stichtage in aufsteigender Reihenfolge bis heute angeben. Höchstens 10.001 Tage wählen.');
 const opening={},closing={},prices={};
 entries.forEach(({isin,quotes},index)=>{
  const row=read(index);
  opening[isin]=number(row.opening,'Anfangsmenge für '+isin);
  const quantity=number(row.closing,'Schlussmenge für '+isin);
  const series=new Map([...quotes].filter(([day])=>day>=start&&day<=end));
  for(const line of row.prices.split(/\r?\n/)){
   if(!line.trim())continue;
   const [day,price,extra]=line.trim().split(/\s+/);
   if(!validCalendarDate(day)||day<start||day>end||extra||!price)
    throw Error('Kurszeile für '+isin+' prüfen. Pro Tag Datum und EUR-Kurs im Zeitraum angeben.');
   const rate=number(price,'Kurs für '+isin+' am '+day);
   if(units(rate)<=0n||series.has(day))throw Error('Kurs für '+isin+' am '+day+' ist nicht positiv oder bereits vorhanden.');
   series.set(day,rate);
  }
  if(units(quantity)>0n)closing[isin]={quantity,price:series.get(end)};
  series.delete(end);prices[isin]=[...series];
 });
 return {method:'securities',start,end,opening,closing,prices};
}

// No file picker, access to save(), or modification of the import plan.
export function mountDepotReview(host,files,model,esc){

 const native=files.filter(f=>f.kind==='flatex');
 const documents=native.filter(f=>f.document?.type==='depot').map(f=>f.document);
 if(!documents.length)return;

 const note=message=>{host.textContent='Optionale Depotbewertung offen. '+message+' Die Buchungsprüfung bleibt unabhängig.';};
 if(native.some(f=>f.failed)||documents.some(doc=>doc.dialect))
  return note('Für den Verlauf sind lesbare klassische Depotexporte mit Nummer und Depot erforderlich.');
 let evidence;
 try{evidence=depotReviewEvidence(model,documents);}catch(err){return note(err.message);}
 const {entries,start}=evidence;
 host.innerHTML=`<details class="advanced-apis" id="depotPreview">
  <summary>Flatex · Depotverlauf prüfen (optional)</summary>
  <p>Die Depot-CSV genügt für die Wertpapierumsätze. Die Konto-CSV ist optional und dient dem Cash-Abgleich. Ledger Live ist ein Vergleichsbeleg. Dafür brauchst du keine Exporte von Kraken oder Bitpanda.</p>
  <p>Lokale Vorschau für die aufgeführten ISINs. Stichtage, Mengen und EUR-Tageskurse aus Belegen ergänzen. Für einen Verlauf ab 2025 den 31.12.2024 als Anfang belegen. Auch ausgeglichene Lücken können unentdeckt bleiben.</p>
  <p>Nur die oben ausgewiesenen Buchungen und Belege werden beim Import übernommen. Diese Bewertung und ihre Eingaben werden verworfen.</p>
  <label class="field"><span>Anfangsstichtag ohne Order</span><input type="date" id="depotStart" value="${esc(start)}"></label>
  <label class="field"><span>Schlussstichtag</span><input type="date" id="depotEnd"></label>
  <p>Bei einem belegten Nullbestand 0 eintragen. Keine Tausendertrennzeichen verwenden. Beim Wechsel der Datei werden die Angaben hier entfernt.</p>
  ${entries.map(({isin,mark,quotes})=>`<fieldset>
   <legend>${esc(isin)}</legend>
   <label class="field"><span>Anfangsmenge</span><input data-opening inputmode="decimal" maxlength="52" value="${esc(mark?.quantity||'')}"></label>
   <label class="field"><span>Schlussmenge</span><input data-closing inputmode="decimal" maxlength="52"></label>
   <label class="field"><span>Fehlende EUR-Tageskurse bis einschließlich Schlussstichtag · je Zeile JJJJ-MM-TT und Kurs</span><textarea data-prices maxlength="600000" placeholder="2025-01-02 12,50"></textarea></label>
   <small>${quotes.size} gespeicherte Kurstage für dieses Depot verfügbar.</small>
  </fieldset>`).join('')}
  <button type="button" class="btn outline" id="depotCheck">Verlauf berechnen</button>
  <div id="depotStatus" role="status" tabindex="-1"></div><div id="depotResult"></div>
 </details>`;
 // A partially edited date in this optional, read-only calculation must
 // never block a valid journal import through native form validation.
 const root=host.querySelector('#depotPreview');
 for(const field of root.querySelectorAll('input,textarea'))field.setAttribute('form','depotCalculation');
 const find=s=>root.querySelector(s),status=find('#depotStatus'),result=find('#depotResult');
 const groups=[...host.querySelectorAll('fieldset')];
 const clear=()=>{result.replaceChildren();status.textContent='';};
 root.oninput=event=>{
  clear();
  if(event.target.id==='depotStart')groups.forEach((group,i)=>{
   group.querySelector('[data-opening]').value=event.target.value===start?entries[i].mark?.quantity||'':'';
  });
 };
 root.onkeydown=event=>{if(event.key==='Enter'&&event.target.matches('input'))event.preventDefault();};
 find('#depotCheck').onclick=()=>{
  clear();
  try{
   const options=depotOptions(find('#depotStart').value,find('#depotEnd').value,entries,i=>{
    const value=attr=>groups[i].querySelector('[data-'+attr+']').value;
    return {opening:value('opening'),closing:value('closing'),prices:value('prices')};
   });
   const report=previewParsedDepot(documents,options);
   render(result,report,esc);
   status.textContent=[...report.audit.warnings,report.error?'Bewertung gestoppt. '+report.error:
    'Vorschau · '+report.days.length+' Kalendertage · '+report.audit.orders+' Orders'].join(' ');
  }catch(err){status.textContent=err.message;}
  status.focus();
 };
}
