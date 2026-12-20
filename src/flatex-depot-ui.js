import {previewDepot} from './flatex-depot-preview.js';
import {calendarDateLabel as date,exactQuantityLabel as quantity,euroFormatter} from './format.js';
import {drawInteractiveChart,attachChartInteractions} from './dashboard-ui.js';

const fields=`
 <section id="depotPreview">
  <p>Nur Vorschau auf diesem Gerät. Die Daten bleiben außerhalb des Portfolios und werden beim Schließen verworfen.</p>
  <label class="field"><span>Flatex-Depot-CSV · alle Dateien gemeinsam wählen</span>
   <input type="file" id="depotFiles" accept=".csv,text/csv,text/plain" multiple></label>
  <p class="small-help">Nur Depot-CSV im klassischen Format mit Nummer und Depot auswählen. Diese Vorschau verarbeitet keine Konto-CSV. Eine neue Auswahl ersetzt die vorige.</p>
  <label class="field"><span>Stichtage, Anfangs- und Schlussbestand sowie EUR-Tageskurse (config.json)</span>
   <input type="file" id="depotConfig" accept=".json,application/json"></label>
  <button class="btn primary" type="button" id="depotCheck">Vorschau prüfen</button>
  <div id="depotStatus" role="status" tabindex="-1"></div>
  <div id="depotResult"></div>
 </section>`;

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

export function openDepotPreview({showDialog,esc}){
 showDialog('Flatex-Depot · Lokale Vorschau','BUCHUNGEN',fields,()=>false,{readOnly:true});
 const root=document.getElementById('depotPreview');
 if(!root)return;
 const config=root.querySelector('#depotConfig'),files=root.querySelector('#depotFiles');
 const status=root.querySelector('#depotStatus'),result=root.querySelector('#depotResult');
 document.getElementById('saveDialog').hidden=true;
 let generation=0;
 function clear(){
  generation++;status.replaceChildren();result.replaceChildren();
 }
 root.onchange=clear;
 root.querySelector('#depotCheck').onclick=async()=>{
  clear();
  const ticket=generation,selected=[...files.files],source=config.files[0];
  const announce=message=>{status.textContent=message;status.focus();};
  if(!source||!selected.length)return announce('Bitte config.json und mindestens einen Depotexport wählen.');
  if(source.size>10000000||selected.some(f=>f.size>2000000)||selected.length>20)
   return announce('Bis zu 20 Depotexporte mit je maximal 2 MB und eine Kursdatei bis 10 MB wählen.');
  status.textContent='Bestände werden geprüft …';
  try{
   const [text,...bytes]=await Promise.all([source.text(),...selected.map(async file=>new Uint8Array(await file.arrayBuffer()))]);
   if(ticket!==generation||!root.isConnected)return;
   // Preserve original decimal literals where JSON source access is supported.
   const options=JSON.parse(text,(_key,v,context)=>typeof v==='number'?context?.source??v:v);
   const report=previewDepot(bytes,options);
   render(result,report,esc);
   announce([...report.audit.warnings,report.error?'Prüfung gestoppt. '+report.error:
    'Vorschau · '+report.days.length+' Kalendertage · '+report.audit.orders+' Orders'].join(' '));
  }catch{
   if(ticket===generation&&root.isConnected)announce('Dateien nicht lesbar. JSON-Format und lokale Verfügbarkeit der Dateien prüfen.');
  }
 };
 return ()=>{clear();root.remove();};
}
