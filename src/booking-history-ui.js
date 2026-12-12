import {linkedDetailAnchor} from './section-views.js';
import {canOpenModal,configureModal,openModal} from './modal.js';
import {calendarDateLabel,exactQuantityLabel} from './format.js';
import {saveRetainedHistory,historyIdentity} from './history-evidence-cache.js';
import {historicalExchangeRates} from './market.js';
import {historyGapCoverage,historyGapRange,historyGapSource,recoverHistoryGaps} from './history-gap-recovery.js';
import {expectedSecurityTradingDays} from './security-trading-calendar.js';
import {projectHistoricalPosition,localHistoricalPrices} from './historical-position-value.js';
import {drawInteractiveChart,attachChartInteractions} from './dashboard-ui.js';
import {fetchPositionMarketHistory} from './position-history.js';
import {positionHistory} from './booking-history.js';
import {escapeHTML as esc,money} from './model.js';
import {bookingTypeLabel,TX_TYPES} from './transactions.js';
import {CHART_PERIODS,filterChartPeriod} from './chart-periods.js';
import {validateImportedPriceHistory} from './historical-csv.js';
import {units,exact,mul} from './decimal.js';
// Display rounding only; exact stored quantities remain available on focus/hover.
export const historicalNumber=value=>new Intl.NumberFormat('de-AT',{maximumSignificantDigits:8,notation:Number(value)!==0&&Math.abs(Number(value))<0.000001?'scientific':'standard'}).format(value);
// Axis labels describe the selected metric; quantities never inherit a currency.
export function historicalAxisLabel(value,currency=null){
 const n=Number(value);if(!Number.isFinite(n))return '–';
 return new Intl.NumberFormat(currency==='EUR'?'de-DE':'de-AT',{maximumSignificantDigits:3,notation:n!==0&&Math.abs(n)<0.000001?'scientific':'compact',...(currency?{style:'currency',currency,currencyDisplay:'narrowSymbol'}:{})}).format(n);
}
const historicalCell=(label,value,fallback)=>'<td data-label="'+esc(label)+'"'+(value==null?'':' tabindex="0" title="Exakter Wert: '+esc(value)+'" aria-label="'+esc(label+': '+historicalNumber(value)+'. Exakter Wert: '+value)+'"')+'>'+esc(value==null?fallback:historicalNumber(value))+'</td>';
const historicalDate=calendarDateLabel;
const signed=q=>q===null?'Änderung unbekannt':(units(q)>0n?'+':'')+exactQuantityLabel(q);
export function linkedObjectBookingMarkup({booking,entry,links,archived}){
 const facts=[...links.map(({role,name})=>[role,name]),['Buchungs-ID',booking.id],['Journal-ID',entry.id],
  ...(booking.transferMatch?.reference?[['Transferbeleg',booking.transferMatch.reference]]:[]),
  ...(entry.evidenceIds??[]).map(id=>['Beleg-ID',id])];
 return '<details class="advanced-apis"><summary>'+
  esc([calendarDateLabel(booking.date),bookingTypeLabel(booking),booking.positionName,archived?'Archiviert':''].filter(Boolean).join(' · '))+
  '</summary><dl class="holding-facts">'+facts.map(([label,value])=>'<div><dt>'+esc(label)+'</dt><dd>'+esc(value)+'</dd></div>').join('')+'</dl><p>'+linkedDetailAnchor('booking',booking.id,'Buchung im Journal')+'</p></details>';
}
export function bookingRowMarkup(b,model,{archived=false,managementReason='',editAction='',transferAction='',transferGroup,archivedIds,detailsAvailable=true}={}){
 const name=b.positionName||model.positions.find(p=>p.id===b.positionId)?.name||'Historische Position';
 const account=model.accounts.find(a=>a.id===(b.accountId||model.positions.find(p=>p.id===b.positionId)?.accountId));
 const entry=model.journalEntries.find(e=>e.id===(b.journalEntryId??b.id)),position=model.positions.find(p=>p.id===b.positionId);
 const source=b.importSource||b.importFingerprint||entry?.source==='csv'?'CSV-/Brokerimport':position?.wallet?.enabled||['wallet','blockchain'].includes(entry?.source)?'Wallet-/Blockchain-Nachweis':b.technical?'Technischer Journalabgleich':entry?.source==='manual'?'Manuell':'Herkunft ungeklärt';
 const transferRows=transferGroup?.legs?.map(({booking,position,account})=>{
  const label=[booking.type==='withdraw'?'Ausgang':'Eingang',account.name,calendarDateLabel(booking.date),
   exactQuantityLabel(booking.quantityExact??booking.quantity)+' '+position.currency,booking.id,archivedIds.has(booking.id)?'archiviert':''].filter(Boolean).join(' · ');
  return '<dd>'+(booking.id===b.id?esc(label)+' · diese Buchung':linkedDetailAnchor('booking',booking.id,label))+'</dd>';
 }).join('');
 const transferFacts=transferGroup?'<div><dt>Buchungen im Transfer</dt>'+(transferRows||'<dd>'+esc(transferGroup.issue)+'</dd>')+'</div>':'';
 const details=[['Vorgang',b.type==='deliver_in'&&b.opening?'Einlieferung ohne Cash-Abfluss':null],
  ['Marktwert bei Eröffnung',b.type==='deliver_in'&&b.opening?(b.opening.marketValueEURExact===null?'Bewertung offen':money(Number(b.opening.marketValueEURExact))):null],
  ['Belegte Anschaffungskosten',b.opening?.costBasisEURExact!=null?money(Number(b.opening.costBasisEURExact)):null],['Transferbeleg',transferGroup?.issue?null:b.transferMatch?.reference],['Konto',account?.name],['Notiz',b.notes],['Buchungs-ID',b.id],['Journal-ID',b.journalEntryId],['Quelle',source],['Zielposition',b.targetPositionId?model.positions.find(p=>p.id===b.targetPositionId)?.name||'Historische Position':null]];
 return '<div class="history-row booking-compact"><div class="booking-main"><time datetime="'+esc(b.date)+'">'+esc(calendarDateLabel(b.date))+'</time><strong>'+esc(name)+'</strong><span>'+esc(b.transferMatch&&!transferGroup?.issue?'Interner Transfer · '+(b.type==='withdraw'?'Ausgang':'Eingang'):bookingTypeLabel(b))+(b.technical?' · technisch':'')+'</span><span class="quantity-display" title="'+esc(b.deltaExact??'Änderung unbekannt')+'">'+esc(signed(b.deltaExact))+'</span><strong>'+(b.technical?'Kein Handel':b.tradeExactEUR!==null?money(Number(b.tradeExactEUR)):'Kein belegter Handelswert')+'</strong><small class="booking-origin">'+esc(source+(archived?' · archiviert':''))+'</small></div><div class="detail-action-row booking-detail-actions"'+(detailsAvailable?'':' hidden')+'><details class="booking-meta"><summary aria-label="Buchungsdetails für '+esc(name)+' am '+esc(calendarDateLabel(b.date))+'">Buchungsdetails</summary><dl class="holding-facts">'+details.filter(([,v])=>v).map(([k,v])=>'<div><dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd></div>').join('')+transferFacts+(b.type==='correction'?'<div><dt>Bestandsabgleich</dt><dd>Mengenänderung aus dem Journal. Kein Kauf, Ertrag oder externer Geldfluss.</dd></div>':'')+'</dl>'+(managementReason?'<details class="booking-permission-details"><summary>Einschränkungen ansehen</summary><p>'+esc(managementReason)+'</p></details>':'')+transferAction+'</details>'+editAction+'</div></div>';
}
export function createBookingHistoryUI({getModel,getRevision=()=>null,assertCurrent,commit}){
 let dialog,positionId,limit,lastLoaded,gapController,loadGeneration=0;const loaded=new Map();
 const el=k=>dialog.querySelector('[data-booking-history="'+k+'"]');
 function gapContext(model,position){
  const local=model.priceHistories?.[position.id];
  const period=CHART_PERIODS.wealth.find(item=>item.value===el('period').value);
  const range=historyGapRange(model,position,period.days);
  const source=historyGapSource(position,model.settings,local);
  return {range,source,dates:expectedSecurityTradingDays(position,range.from,range.to)};
 }
 function renderGaps(state){
  el('gap-progress').textContent=(state.message?state.message+' ':'')+state.prices.length+' Kurslücken · '+state.fx.length+' EUR-FX-Lücken an '+state.total+' erwarteten Handelstagen.';
  el('gap-dates').textContent=[['Kurse',state.prices],['EUR-FX',state.fx]].filter(([,dates])=>dates.length)
   .map(([label,dates])=>label+' – '+dates.slice(0,8).map(calendarDateLabel).join(', ')+(dates.length>8?' und '+(dates.length-8)+' weitere':'')).join(' · ');
 }
 function stopGaps(message){
  if(gapController){gapController.abort(new DOMException(message,'AbortError'));gapController=null;}
  el('gaps-load').disabled=false;
  el('gaps-stop').hidden=true;
 }
 function render(){
  const model=getModel(),p=model.positions.find(p=>p.id===positionId);if(!p)return;
  const local=localHistoricalPrices(model,p);el('load').textContent=local&&local.currency!=='EUR'&&commit?'EUR-Wechselkurse laden & behalten':'Historische Kurse laden';
  const supportsGaps=commit&&['etf','stock','fund'].includes(p.kind);
  el('gaps').hidden=!supportsGaps;
  let gapDates=[];
  if(supportsGaps){
   try{
    const context=gapContext(model,p);gapDates=context.dates;
    el('gap-source').textContent=context.source.ready?'Kursquelle · '+({alpha:'Alpha Vantage',marketstack:'Marketstack',eodhd:'EODHD'}[context.source.source]):context.source.reason;
    el('gaps-load').disabled=Boolean(gapController);
    renderGaps({...historyGapCoverage(model.priceHistories?.[p.id],p.currency,gapDates),total:gapDates.length});
   }catch(error){
    el('gaps-load').disabled=true;el('gap-progress').textContent='';el('gap-dates').textContent='';el('gap-source').textContent=error.message;
   }
  }
  const history=positionHistory(model,p.id),events=filterChartPeriod(history.events,'wealth',el('period').value),view=el('view').value;
  el('quality').textContent='Brutto-Kaufvolumen: '+money(Number(history.grossBuysExactEUR))+(history.unknownBuys?' · '+history.unknownBuys+' Käufe ohne belegten Betrag':'')+'. Gebührenlücken und fehlende frühe Vorgänge erlauben keine Rendite- oder Steueraussage. '+(history.openingUndated?'Eröffnungsbestand ohne belegtes Datum. ':'')+'Unbekannte Bestände bleiben offen; keine Fortschreibung heutiger Kurse.';
  let prices=new Map();try{const imported=model.priceHistories?.[p.id];if(imported&&p.currency==='EUR')prices=new Map(validateImportedPriceHistory(imported,p).points.map(x=>[x.date,x.total]));}catch{}
  const rows=events.slice(0,limit);
  if(view==='events')el('output').innerHTML=rows.map(b=>bookingRowMarkup(b,model)).join('')||'<p>Keine Vorgänge in diesem Zeitraum.</p>';
  else{
   const key=JSON.stringify([positionId,historyIdentity(p),model.settings,model.priceHistories?.[positionId]]);
   const marketHistory=localHistoricalPrices(model,p)??loaded.get(key)??null;
   const projection=projectHistoricalPosition(model,p.id,{marketHistory,expectedDates:gapDates});
   const rows=filterChartPeriod(projection.rows,'wealth',el('period').value);
   const points=view==='price'&&marketHistory?filterChartPeriod(marketHistory.points,'wealth',el('period').value).map(point=>({date:point.date,priceExact:String(point.total),quantityExact:null,fxExact:null,fxDate:null,valueEURExact:null,source:marketHistory.source})):rows.filter(r=>view==='balances'?r.quantityExact!==null:view==='price'?r.priceExact!==null:r.valueEURExact!==null);
   const segmentByDate=new Map(projection.segments.flatMap((segment,index)=>segment.map(r=>[r.date,index])));
   const gapIndex=new Map(gapDates.map((date,index)=>[date,index]));
   const priceGap=(before,after)=>gapIndex.has(before)&&gapIndex.has(after)&&gapIndex.get(after)-gapIndex.get(before)>1||
    (Date.parse(after)-Date.parse(before))/864e5>(p.kind==='crypto'?1:4);
   const samples=points.map((r,index)=>({date:r.date,detail:view==='price'?'Kursbeobachtung · '+r.source:'Bestand '+(r.quantityExact??'unbekannt')+' · Kurs '+(r.priceExact??'fehlt')+' '+(marketHistory?.currency||p.currency)+' · EUR-Faktor '+(r.fxExact??'fehlt')+' vom '+(r.fxDate??'unbekannt')+' · '+r.source,total:Number(view==='balances'?r.quantityExact:view==='price'?r.priceExact:r.valueEURExact),breakBefore:index>0&&(view==='price'?priceGap(points[index-1].date,r.date):(rows.indexOf(r)!==rows.indexOf(points[index-1])+1||(view==='balances'?(Date.parse(r.date)-Date.parse(points[index-1].date))/864e5>(p.kind==='crypto'?1:4):segmentByDate.get(r.date)!==segmentByDate.get(points[index-1].date))))}));
   const unitsLabel=view==='balances'?'Bestand':view==='price'?'Kurs ('+(marketHistory?.currency||p.currency)+')':'Positionswert (€)';
   const hasGaps=view==='price'?points.some((r,i)=>i&&priceGap(points[i-1].date,r.date)):rows.some(r=>view==='balances'?r.quantityExact===null:view==='price'?r.priceExact===null:r.valueEURExact===null)||(view==='balances'?samples.some(sample=>sample.breakBefore):projection.segments.length>1);
   const fmt=view==='balances'?v=>String(v):view==='price'?v=>historicalNumber(v)+' '+(marketHistory?.currency||p.currency):money;
   const axisFormat=view==='balances'?v=>historicalAxisLabel(v):view==='price'?v=>historicalAxisLabel(v,marketHistory?.currency||p.currency):undefined;
   // Keep metric-specific evidence boundaries; never interpolate unknown values.
   el('output').innerHTML='<h3>'+esc(p.name)+' · '+esc(unitsLabel)+'</h3>'+
    (samples.length>=2?drawInteractiveChart(samples,{money:fmt,esc,dateLabel:historicalDate,axisFormat,disjoint:hasGaps}):'<p>'+esc(projection.reason||'Weniger als zwei belegte Punkte in diesem Zeitraum. Anderen Zeitraum wählen.')+'</p>')+
    (hasGaps?'<p class="small-help">Teilweise verfügbar · Lücken werden nicht verbunden.</p>':'')+'<p class="small-help">'+esc(view==='balances'?'Datierte Bestandsnachweise':marketHistory?.source||'Lokale Nachweise')+(view==='price'?' · Datierte Kursbeobachtungen. Keine Positionsbewertung.':view==='balances'?' · Keine Positionsbewertung.':' · damaliger EOD-Bestand × damaliger Schlusskurs × historischer EUR-Faktor. Keine Rendite.')+'</p>'+
    '<p class="small-help historical-number-note">Anzeige gerundet · exakte Mengen, Kurse und EUR-Faktoren durch Antippen oder Tastaturfokus auf die Zahl.</p><div class="wallet-history-table booking-value-table"><table role="table" aria-label="Historische Positionswerte"><thead><tr><th scope="col">Datum</th><th scope="col">Bestand</th><th scope="col">Kurs</th><th scope="col">EUR-Faktor</th><th scope="col">Positionswert</th></tr></thead><tbody>'+rows.slice(-limit).reverse().map(r=>'<tr><td data-label="Datum"><time datetime="'+esc(r.date)+'">'+esc(historicalDate(r.date))+'</time></td>'+historicalCell('Bestand',r.quantityExact,'Unbekannt')+historicalCell('Kurs',r.priceExact,'Fehlt')+historicalCell('EUR-Faktor',r.fxExact,'Fehlt')+'<td data-label="Positionswert">'+esc(r.valueEURExact===null?'Unbekannt':money(Number(r.valueEURExact)))+'</td></tr>').join('')+'</tbody></table></div>';
   attachChartInteractions(el('output'));
  }
  el('more').hidden=view!=='events'||events.length<=limit;
 }
 function mount(){
  dialog=document.createElement('dialog');dialog.className='app-dialog wallet-history-dialog';dialog.id='bookingHistoryDialog';dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-labelledby','bookingHistoryTitle');
  dialog.innerHTML='<div class="dialog-head"><h2 id="bookingHistoryTitle" tabindex="-1">Historie</h2><button type="button" class="icon-close" data-booking-history="close" data-dialog-close aria-label="Schließen">×</button></div><div class="wallet-history-body dialog-body"><div class="wallet-history-controls"><label class="field"><span>Anzeigezeitraum</span><select data-booking-history="period">'+CHART_PERIODS.wealth.map(p=>'<option value="'+p.value+'"'+(p.value==='all'?' selected':'')+'>'+p.label+'</option>').join('')+'</select></label><label class="field"><span>Ansicht</span><select data-booking-history="view"><option value="eur">Wert (€)</option><option value="price">Kurs</option><option value="balances">Bestand</option><option value="events">Transaktionen</option></select></label></div><button type="button" class="btn outline" data-booking-history="load">Historische Kurse laden</button><p role="status" data-booking-history="load-status"></p><details data-booking-history="gaps" hidden><summary>Fehlende Intervalle nachladen</summary><p class="small-help" data-booking-history="gap-source"></p><label><input type="checkbox" data-booking-history="gaps-rights"> Ich darf die Kurs- und EUR-FX-Daten abrufen und lokal speichern.</label><div class="detail-action-row"><button type="button" class="btn outline" data-booking-history="gaps-load">Fehlende Tage nachladen</button><button type="button" class="btn outline" data-booking-history="gaps-stop" hidden>Abbrechen</button></div><p role="status" data-booking-history="gap-progress"></p><p class="small-help" data-booking-history="gap-dates"></p></details><details data-booking-history="retain" hidden><summary>Kurse lokal behalten</summary><label><input type="checkbox" data-booking-history="rights"> Ich darf diese Kursdaten lokal speichern.</label><label><input type="checkbox" data-booking-history="replace"> Abweichende lokale Quelle ausdrücklich ersetzen</label><button type="button" class="btn outline" data-booking-history="save-prices">Kurse behalten</button><p class="small-help">Keine Änderung an Buchungen oder Beständen. Gespeicherte Kurse bleiben offline und im Backup erhalten.</p></details><p class="small-help" data-booking-history="quality"></p><section data-booking-history="output" aria-label="Buchungshistorie"></section><button type="button" class="btn outline" data-booking-history="more">Weitere Vorgänge anzeigen</button></div>';
  dialog.insertAdjacentHTML('beforeend','<div class="dialog-footer"><button type="button" class="btn light" data-dialog-close>Schließen</button></div>');
  document.body.append(dialog);
  configureModal(dialog,{beforeClose:()=>{loadGeneration++;stopGaps('Verlauf geschlossen.');}});
  globalThis.addEventListener('pagehide',()=>stopGaps('Seite verlassen.'));
  el('period').onchange=()=>{stopGaps('Zeitraum geändert.');limit=100;render();};
  el('view').onchange=()=>{limit=100;render();};
  el('gaps-stop').onclick=()=>gapController?.abort(new DOMException('Abgebrochen. Zum Fortsetzen erneut starten.','AbortError'));
  el('gaps-load').onclick=async()=>{
   if(gapController)return;
   const model=getModel(),p=model.positions.find(item=>item.id===positionId);
   if(!p)return;
   const id=positionId,controller=new AbortController();
   gapController=controller;el('gaps-load').disabled=true;el('gaps-stop').hidden=false;
   let latest;
   try{
    const {range}=gapContext(model,p);
    await recoverHistoryGaps({
     positionId:id,range,rightsConfirmed:el('gaps-rights').checked,signal:controller.signal,
     read:()=>({model:getModel(),revision:getRevision()}),assertCurrent,commit,
     onProgress:state=>{
      if(gapController!==controller)return;
      if(state.writes!==latest?.writes&&state.writes>0)render();
      latest=state;renderGaps(state);
     }
    });
   }catch(error){
    if(gapController===controller){
     const message=error.name==='QuotaExceededError'?'Browserspeicher voll. Letzte Ergänzung blieb offen.':error.message;
     if(latest)renderGaps({...latest,message});else el('gap-progress').textContent=message;
    }
   }finally{
    if(gapController===controller)stopGaps('Abruf beendet.');
   }
  };
  el('load').onclick=async()=>{
   const m=getModel(),p=m.positions.find(position=>position.id===positionId);
   if(!p)return;
   if(globalThis.navigator?.onLine===false){el('load-status').textContent='Offline. Gespeicherte Kurse bleiben verfügbar.';return;}
   const generation=++loadGeneration,requestedId=positionId,revision=getRevision(),baseline=JSON.stringify(m);
   const key=JSON.stringify([requestedId,historyIdentity(p),m.settings,m.priceHistories?.[requestedId]]);
   const openRequest=()=>generation===loadGeneration&&dialog.open&&positionId===requestedId;
   const checkCurrent=()=>{
    if(!openRequest()||getRevision()!==revision||getModel()!==m||JSON.stringify(m)!==baseline)throw Error('Portfolio geändert. Kurse erneut laden.');
   };
   el('load').disabled=true;el('load-status').textContent='Historische Kurse werden geladen …';
   try{
    const local=localHistoricalPrices(m,p);
    if(local&&local.currency!=='EUR'&&commit){
     const known=new Map((local.fxPoints??[]).map(rate=>[rate.date,rate]));
     const missing=local.points.map(point=>Object.hasOwn(point,'valuationDate')?point.valuationDate:point.date).filter(date=>date&&!known.has(date)).sort();
     if(!missing.length){el('load-status').textContent='EUR-Wechselkurse für diese Kursdaten sind bereits gespeichert.';return;}
     const rates=await historicalExchangeRates(local.currency,missing[0],missing.at(-1));
     checkCurrent();
     const missingDays=new Set(missing),additions=rates.filter(rate=>missingDays.has(rate.date));
     if(!additions.length)throw Error('Keine historischen EUR-Wechselkurse verfügbar.');
     for(const rate of additions)known.set(rate.date,rate);
     const fxPoints=[...known.values()].sort((a,b)=>a.date.localeCompare(b.date));
     const clean=validateImportedPriceHistory({...local,fxPoints},p);
     await commit({...m,priceHistories:{...m.priceHistories,[p.id]:clean}});
     if(openRequest()){render();el('load-status').textContent='Historische EUR-Wechselkurse lokal gespeichert. Fehlende Tage bleiben offen.';}
     return;
    }
    const period=CHART_PERIODS.wealth.find(item=>item.value===el('period').value),days=period?.days&&period.days<=1826?period.days:365;
    const history=await fetchPositionMarketHistory(p,m.settings,days);
    checkCurrent();
    if(history.currency!=='EUR'&&history.points.length){
     try{history.fxPoints=await historicalExchangeRates(history.currency,history.points[0].date,history.points.at(-1).date);}
     catch{history.fxPoints=[];}
     checkCurrent();
    }
    lastLoaded={positionId:requestedId,history,baseline,model:m,revision};
    el('retain').hidden=!commit;
    loaded.set(key,{...history,priceType:p.kind==='crypto'?'crypto-daily':'close'});
    if(loaded.size>20)loaded.delete(loaded.keys().next().value);
    render();el('load-status').textContent='Geladene Quelle: '+history.source+'. Tatsächliche Abdeckung wird angezeigt.';
   }catch(error){
    if(openRequest()){
     const reason=/429|Limit|quota/i.test(error.message)?'Anbieterlimit erreicht. ':/401|403|Tarif/i.test(error.message)?'Anbieterzugriff verweigert. ':'';
     el('load-status').textContent=error.message==='Portfolio geändert. Kurse erneut laden.'?error.message:
      reason+'Kurse nicht verfügbar. Vorhandene Daten bleiben erhalten.';
    }
   }finally{if(openRequest())el('load').disabled=false;}
  };
  el('save-prices').onclick=async()=>{if(!lastLoaded||!commit)return;try{if(getModel()!==lastLoaded.model||getRevision()!==lastLoaded.revision||JSON.stringify(getModel())!==lastLoaded.baseline||lastLoaded.positionId!==positionId)throw Error('Portfolio geändert. Kurse erneut laden.');const saved=await saveRetainedHistory(getModel(),positionId,lastLoaded.history,{rightsConfirmed:el('rights').checked,replace:el('replace').checked},commit);lastLoaded=null;el('retain').hidden=true;render();el('load-status').textContent=saved?'Kursdaten lokal gespeichert. Buchungen und Bestände unverändert.':'Diese Kursdaten sind bereits lokal gespeichert.';}catch(error){el('load-status').textContent='Nicht gespeichert: '+error.message;}};
  el('more').onclick=()=>{limit+=100;render();};
 }
 return {open(id,button){if(!dialog)mount();if(!canOpenModal(dialog))return;loadGeneration++;positionId=id;limit=100;lastLoaded=null;el('load').disabled=false;el('retain').hidden=true;el('gaps').open=false;el('gaps-rights').checked=false;el('period').value='all';el('view').value='eur';el('load-status').textContent='';render();openModal(dialog,button);}};
}

// Touch long-press gesture shared by the position, booking and reference lists (UI-only).
// Touch/pen long press that only opens the existing management mode for one row.
// It never mutates data itself; the caller decides what the press selects.
const INTERACTIVE='a,button,input,select,textarea,summary,label,[role="button"],[contenteditable="true"]';
export const LONG_PRESS_MS=500;
export const LONG_PRESS_SLOP=10;
export const GHOST_CLICK_MS=700;
// Upper bound while the finger is still down; a lost release event must never swallow later clicks.
export const HOLD_GUARD_MS=3000;

export function attachRowLongPress(container,{rowSelector,idOf,enabled,onLongPress,delay=LONG_PRESS_MS,slop=LONG_PRESS_SLOP,now=()=>performance.now()}){
 let state=null,guard=null;
 const pointers=new Set();
 const clear=()=>{if(state){clearTimeout(state.timer);state=null;}};
 const cancel=()=>{clear();guard=null;pointers.clear();};
 const rowOf=target=>target?.closest?.(rowSelector);
 const isGuarded=target=>{const row=rowOf(target);return guard&&now()<guard.until&&row&&container.contains(row)&&idOf(row)===guard.id;};
 const fromGesture=event=>guard&&now()<guard.until&&(
  event.pointerId===guard.pointerId&&event.pointerType===guard.pointerType||
  container.contains(event.target)&&Math.hypot(event.clientX-guard.x,event.clientY-guard.y)<=slop);
 const down=event=>{
  // Any deliberate new pointer action supersedes the preceding gesture's click guard.
  guard=null;
  if(event.pointerType==='mouse'||event.button>0)return;
  // A new primary touch starts a new gesture, including after a lost release.
  if(event.isPrimary&&!state)pointers.clear();
  pointers.add(event.pointerId);
  if(pointers.size>1){clear();return;}
  if(!container.contains(event.target)||!enabled()||event.target.closest(INTERACTIVE))return;
  const row=rowOf(event.target);if(!row||!container.contains(row))return;
  const id=idOf(row);if(!id)return;
  clear();
  state={row,id,x:event.clientX,y:event.clientY,pointerId:event.pointerId,pointerType:event.pointerType,timer:setTimeout(()=>{
   const current=state;state=null;
   if(!current||!current.row.isConnected||!enabled())return;
   guard={id:current.id,pointerId:current.pointerId,pointerType:current.pointerType,x:current.x,y:current.y,until:now()+HOLD_GUARD_MS};
   onLongPress(current.id,current.row);
  },delay)};
 };
 const move=event=>{
  if(!state||event.pointerId!==state.pointerId||event.pointerType!==state.pointerType)return;
  if(Math.hypot(event.clientX-state.x,event.clientY-state.y)>slop||!state.row.contains(document.elementFromPoint(event.clientX,event.clientY)))clear();
 };
 const release=event=>{
  if(event.pointerType==='mouse')return;
  pointers.delete(event.pointerId);
  if(state&&event.pointerId===state.pointerId)clear();
  if(guard&&event.pointerId===guard.pointerId&&event.pointerType===guard.pointerType){if(event.type==='pointercancel')guard=null;else{guard.until=now()+GHOST_CLICK_MS;guard.x=event.clientX;guard.y=event.clientY;}}
 };
 // Observe all touches: a second finger outside the list also cancels a pending press.
 // The pressed row is re-rendered, so release events must be observed on the document.
 document.addEventListener('pointerdown',down,true);
 document.addEventListener('pointermove',move,true);
 document.addEventListener('pointerup',release,true);
 document.addEventListener('pointercancel',release,true);
 const leave=event=>{if(state&&event.pointerId===state.pointerId&&event.pointerType===state.pointerType)clear();};
 container.addEventListener('pointerleave',leave);
 // Any scroll in the page (capture) means the finger is panning, not pressing.
 window.addEventListener('scroll',clear,{capture:true,passive:true});
 window.addEventListener('blur',cancel);
 const contextMenu=event=>{if(state||fromGesture(event)||isGuarded(event.target))event.preventDefault();};
 container.addEventListener('contextmenu',contextMenu);
 // Re-rendering can move another row under the lifting finger. Match that same
 // gesture too, while a deliberate new pointer action or keyboard click remains independent.
 const swallow=event=>{
  if(event.detail===0||!fromGesture(event)&&!isGuarded(event.target))return;
  guard=null;event.preventDefault();event.stopPropagation();event.stopImmediatePropagation();
 };
 document.addEventListener('click',swallow,true);
 return {cancel,destroy(){cancel();document.removeEventListener('pointerdown',down,true);document.removeEventListener('pointermove',move,true);document.removeEventListener('pointerup',release,true);document.removeEventListener('pointercancel',release,true);document.removeEventListener('click',swallow,true);container.removeEventListener('pointerleave',leave);container.removeEventListener('contextmenu',contextMenu);window.removeEventListener('scroll',clear,{capture:true});window.removeEventListener('blur',cancel);}};
}
