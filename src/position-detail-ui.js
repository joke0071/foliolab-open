import {observedHoldings} from './holding-observations.js';
import {exact,units,div} from './decimal.js';
import {importedPositions} from './csv-holdings.js';
import {positionValuation,grossPositionValueExact} from './fx-state.js';
import {replayJournalQuantities} from './transactions.js';
import {quoteDateLabel,calendarDateLabel,exactQuantityLabel,svg} from './format.js';
import {projectHistoricalPosition} from './historical-position-value.js';
import {marketHistoryCapability,fetchPositionMarketHistory,availablePositionPeriods,observedPositionPeriods,filterHistoryByDays} from './position-history.js';
import {renderChartPeriodButtons,syncChartPeriodButtons} from './chart-periods.js';
import {drawInteractiveChart,attachChartInteractions} from './dashboard-ui.js';
import {importedHistoryForPeriod} from './historical-csv.js';
import {positionBookingTimeline} from './position-bookings.js';
import {hasMissingPositionValue,displayQuotePrice,valuationEvidenceLabels} from './quote-quality.js';

/** Browser exceptions cannot distinguish a CORS rejection from a network blocker.
 * Always display a complete, credential-safe explanation rather than a raw
 * truncated provider exception. */
export function safeHistoryError(error,{security=false}={}){
 const reason=String(error?.message||error||'');
 if(/EODHD im Browser|Netzwerk|CORS|NetworkError|Failed to fetch|Load failed|Zeitüberschreitung/i.test(reason))
  return 'Der Kursanbieter ist aus diesem Browser nicht erreichbar. Möglich sind CORS, Netzwerkfilter oder eine Verbindungssperre. '+(security?'Der API-Schlüssel konnte deshalb nicht überprüft werden.':'Es wurden keine historischen Kurse übernommen.');
 if(/HTTP 401|HTTP 403|HTTP 402|Zugang|Tarif/i.test(reason))
  return 'Der Kursanbieter hat den Abruf abgelehnt. Bitte API-Schlüssel, Tarif und freigeschaltete Börsen prüfen.';
 if(/429|Ratenlimit|rate limit|quota/i.test(reason))
  return 'Das Abruflimit ist erreicht. Bitte später erneut versuchen oder den API-Tarif prüfen.';
 if(/Zu wenige|weniger als zwei|nicht genügend|keine.*Kursdaten/i.test(reason))
  return 'Für den ausgewählten Zeitraum liegen nicht genug historische Kurse vor. Bitte einen längeren Zeitraum wählen.';
 return 'Der Kursanbieter konnte aktuell keinen verlässlichen Kursverlauf liefern. Bitte Datenquelle, Börsenkürzel und Verbindung prüfen.';
}
function collapsedHistory(message,{esc,id='',retry=false}){
 const action=retry?'<button type="button" class="position-history-retry" data-action="retry-price-chart" data-id="'+esc(id)+'">Erneut prüfen</button>':'';
 return '<details class="position-history-compact"><summary>Kursverlauf nicht verfügbar</summary><p class="position-history-unavailable">'+esc(message)+'</p>'+action+'</details>';
}

const quoteCurrency=(value,currency)=>new Intl.NumberFormat(currency==='EUR'?'de-DE':'de-AT',{style:'currency',currency,maximumFractionDigits:currency==='JPY'?0:6}).format(value);
const securityKind=p=>['etf','stock','fund'].includes(p.kind);
const positionCharts=new WeakMap();
function positionChartTools(p,model,esc){
 if(!securityKind(p)&&p.kind!=='crypto')return '';
 const imported=model.priceHistories?.[p.id];
 const dialogId='positionTools-'+encodeURIComponent(p.id), titleId=dialogId+'Title';
 const csv=securityKind(p)?'<div class="position-csv-actions"><button class="position-csv-import" type="button" data-action="import-price-history" data-id="'+esc(p.id)+'">'+
  svg('folder',14)+(imported?'CSV-Kursverlauf ersetzen':'CSV-Kursverlauf importieren')+'</button>'+
  (imported?'<button type="button" class="position-csv-remove" data-action="remove-price-history" data-id="'+esc(p.id)+'">'+svg('trash',14)+'CSV-Kursverlauf entfernen</button>':'')+
  '</div><p class="position-csv-help">Datum und Schlusskurs in der Handelswährung dieser Position. Die Datei bleibt lokal.</p>':'';
 return '<div class="chart-period position-period" role="group" aria-label="Zeitraum des Kursverlaufs">'+
  '<div class="position-period-presets"></div><details class="position-period-more"'+(csv?'':' hidden')+
  '><summary aria-label="Weitere Zeiträume und Kursdaten" title="Weitere Zeiträume und Kursdaten">⋯</summary>'+
  '<dialog id="'+dialogId+'" class="position-period-popover app-dialog dialog-compact" role="dialog" aria-modal="true" aria-labelledby="'+titleId+'">'+
  '<div class="dialog-head"><h2 id="'+titleId+'" tabindex="-1">Zeiträume und Kursdaten</h2><button class="icon-close" type="button" data-dialog-close aria-label="Schließen">×</button></div>'+
  '<div class="dialog-body"><div class="position-period-extended"></div>'+csv+'</div>'+
  '<div class="dialog-footer"><button type="button" class="btn light" data-dialog-close>Schließen</button></div></dialog></details></div>';
}

// Use the same FIFO replay as the ledger. A carried opening P&L is not a sale.
export function positionResults(p,model,{includeBasis=false}={}){
 const result={realized:null,unitCost:null,bookGain:null};
 if(p.inventoryOpen)return result;
 const cancelled=new Set(model.bookings?.map(b=>b.flatexCancellation?.originalBookingId).filter(Boolean));
 const sales=model.bookings?.filter(b=>b.positionId===p.id&&b.type==='sell'&&!cancelled.has(b.id))??[];
 const pending=new Set(sales.map(b=>b.journalEntryId));
 let realized=0n,known=sales.length>0&&pending.size===sales.length;
 try{
  const replay=replayJournalQuantities(model,{costPeriod:{
   start:'',end:'9999-12-31',dates:[],positionIds:new Set([p.id]),
   record(entry,post,{kind,basis,proceeds}){
    if(kind!=='sell'||!pending.delete(entry.id))return;
    if(basis==null||proceeds==null)known=false;
    else realized+=proceeds-basis;
   }
  }});
  if(!replay.ok)return result;
  if(known&&!pending.size)result.realized=exact(realized);
  if(p.journalQuantity)return result;
  const costs=replay.costs.get(p.id),qty=units(p.quantityExact??p.quantity);
  if(!costs||qty<=0n||costs.costBasisExact==null||costs.lots.some(lot=>lot.costBasisExact==null)||
     costs.lots.reduce((sum,lot)=>sum+units(lot.quantityExact),0n)!==qty)return result;
  const basis=units(costs.costBasisExact);
  if(includeBasis)result.basisExact=exact(basis);
  result.unitCost=exact(div(basis,qty));
  const market=displayQuotePrice(p)===null?null:grossPositionValueExact(p);
  if(market!==null)result.bookGain=exact(units(market)-basis);
 }catch{/* Incomplete legacy history is not evidence of zero profit. */}
 return result;
}
function resultMarkup(p,model,esc,money){
 if(!(securityKind(p)||p.kind==='crypto')||p.wallet?.enabled||['excluded','liability'].includes(p.valuationMode))return '';
 const {realized,unitCost,bookGain,basisExact}=positionResults(p,model,{includeBasis:true});
 const missingBasis=!p.inventoryOpen&&p.costBasisEUR==null&&basisExact==null&&Number(p.quantityExact??p.quantity)>0;
 let ratios='';
 if(Number(p.quantityExact)>0&&model.bookings?.length&&importedPositions(model).some(row=>row.id===p.id)){
  const percent=new Intl.NumberFormat('de-AT',{style:'percent',minimumFractionDigits:2,maximumFractionDigits:2});
  const label=(amount,total)=>amount!=null&&total!=null&&units(total)>0n?
   esc(percent.format(Number(exact(div(units(amount),units(total)))))):'offen';
  const {positions}=observedHoldings(model);
  const incomplete=positions.some(hasMissingPositionValue)||model.journalEntries.some(e=>e.status==='unresolved-clearing');
  const total=incomplete?null:positionValuation(positions).totalExactEUR;
  ratios='<p class="position-detail-note" data-csv-ratios>'+(missingBasis?'':'Buchgewinn in % · '+label(bookGain,basisExact)+' · ')+
   'Depotgewicht · '+label(incomplete?null:grossPositionValueExact(p),total)+'</p>';
 }
 const rows=[['Realisiert aus Verkäufen',realized],['Buchgewinn',bookGain]];
 if(Number(p.quantityExact??p.quantity)>0)rows.push(['Einstand je Stück',unitCost]);
 return (missingBasis?'<p class="position-detail-note">Einstandswert nicht hinterlegt – Renditekennzahlen offen</p>':'')+'<dl class="position-detail-grid position-results">'+rows.filter(([label,value])=>!missingBasis||value!=null||label.startsWith('Realisiert')).map(([name,value])=>
  '<div><dt>'+name+'</dt><dd><strong>'+esc(value===null?'offen':money(Number(value)))+'</strong></dd></div>').join('')+
  '</dl>'+ratios+'<p class="position-detail-note">Journal-Auswertung nach FIFO · keine Steuerberechnung</p>';
}

export function positionDetailMarkup(p,model,{esc,money,quant,precise=false}){
 // The compact summary already shows the valuation and account-allocation ring.
 // The expanded detail adds only the remaining facts.
 const cost=p.costBasisEUR==null?'–':money(p.costBasisEUR);
 const quotePrice=displayQuotePrice(p);
 const price=quotePrice===null?'Nicht verfügbar':precise?exactQuantityLabel(p.priceExact??quotePrice)+' '+p.currency:quoteCurrency(quotePrice,p.currency||'EUR');
 const quote=String(p.quoteSource||'').trim()?esc(p.quoteSource):'Unbekannt',date=quoteDateLabel(p.quoteAsOf)?' · <time datetime="'+esc(p.quoteAsOf)+'">'+esc(quoteDateLabel(p.quoteAsOf))+'</time>':'';
 const quoteCredit=p.quoteSource==='CoinPaprika'?'<a class="position-history-external" href="https://coinpaprika.com/" target="_blank" rel="noopener noreferrer">Powered by CoinPaprika</a>':'';
 const meta='<div class="position-detail-grid">'+
   [[p.inventoryOpen?'Teilmenge im Journal':p.cashOpenFrom?'Journalteilbetrag':'Bestand',exactQuantityLabel(p.quantityExact??p.quantity)+' '+(p.symbol||(p.kind==='cash'?p.currency:'Stk.'))],
    ['Kurs je Einheit',price],...(p.costBasisEUR==null?[]:[['Einstandswert',cost]])]
   .map(([name,value])=>'<div class="position-detail-stat"><span>'+esc(name)+'</span><strong>'+esc(value)+'</strong></div>').join('')+'</div>';
 const economic=p.valuationMode==='excluded'?'<p class="position-detail-note">Nicht doppelt mitgezählt: Diese Position wird bereits durch eine andere Position repräsentiert.</p>':p.valuationMode==='liability'?'<p class="position-detail-note">Verbindlichkeit: Dieser Betrag wird vom Gesamtvermögen abgezogen.</p>':'';
 const isSecurity=securityKind(p);
 const imported=model.priceHistories?.[p.id];
 const nativeAvailable=Boolean(marketHistoryCapability(p,model.settings));
 const needsOwnChart=nativeAvailable||Boolean(imported);
 const hasMarketKey=Boolean((model.settings?.eodhdWorkerEndpoint&&model.settings?.eodhdWorkerAccessToken)||model.settings?.alphaVantageKey||model.settings?.marketstackKey);
 const noMarketChart=isSecurity&&!needsOwnChart?collapsedHistory(
   (hasMarketKey?'Kein nativer Kursverlauf: Bitte Kursanbieter in „Mehr“, bestätigten Handelsplatz, Börsen-MIC, Ticker und Handelswährung dieser Position prüfen.':'Kein nativer Kursverlauf: Optional Alpha Vantage, Marketstack oder einen eigenen EODHD-Worker unter „Mehr“ einrichten und Handelsplatz, Ticker und Währung prüfen.')+
   ' Lokale Kurse kannst du über ⋯ importieren.',
   {esc}):'';
 const timeline=positionBookingTimeline(model,p.id);
 const eventLabels={buy:'Kauf',sell:'Verkauf',deliver_in:'Einlieferung',deliver_out:'Auslieferung',
  split:'Split',swap:'Tausch',merger:'Fusion',isin_change:'ISIN geändert',ticker_change:'Ticker geändert',
  dividend:'Dividende',interest:'Zinsen',reward:'Staking-Reward',airdrop:'Airdrop',
  transfer:'Transfer',adjust:'Bestandszugang',correction:'Korrektur',fee:'Gebühr',tax:'Steuer'};
 const events=timeline.events.map(e=>{
  const date=/^\d{4}-\d{2}-\d{2}$/.test(e.date)?calendarDateLabel(e.date):'Unbekanntes Datum';
  const qty=e.quantityExact!=null?' · '+esc(exactQuantityLabel(e.quantityExact))+' '+esc(p.symbol||(p.kind==='cash'?p.currency:'Stk.')):'';
  const source=e.source==='csv'?' · CSV-Import':'';
  const role=e.isTarget?' · Zielposition':'';
  return '<div class="history-row"><div><strong>'+esc(date)+' · '+esc(eventLabels[e.type]||e.type)+'</strong>'+
   '<p class="position-detail-note">'+qty+source+role+(e.note?' · '+esc(e.note):'')+'</p></div></div>';
 }).join('');
 const bookingHistory='<details class="position-booking-history"><summary>Gebuchte Vorgänge ('+timeline.total+')</summary>'+
  '<div class="position-chart-options-body">'+
  (timeline.total?events+(timeline.hasMore?'<p class="position-detail-note">Weitere Vorgänge unter „Buchungen“ anzeigen.</p>':''):
   '<p class="position-detail-note">Für diese Position sind noch keine zugeordneten Buchungen erfasst.</p>')+
  '<p class="position-detail-note">Nur dieser Position zugeordnete Buchungen. Ausführungskurse sind kein belegter Nettogewinn. Cash-Dividenden ohne eindeutige Anlagenzuordnung werden nicht hinzugefügt.</p>'+
  '</div></details>';
 const statement=p.depotStatement;
 const opening=statement?'<p class="position-detail-note">'+esc('Flatex · bestätigter Depotauszug vom '+calendarDateLabel(statement.date)+' · '+exactQuantityLabel(statement.quantity)+' Stück · Bewertungskurs '+exactQuantityLabel(statement.price)+' EUR')+'</p>':'';
 const observation=p.observation?'<p class="position-detail-note">'+
  esc('Bestandsnachweis vom '+calendarDateLabel(p.observation.asOf)+' · '+exactQuantityLabel(p.observation.quantityExact)+
   (p.journalQuantity?' · Journal '+exactQuantityLabel(p.journalQuantity)+' · Historie und Einstand offen.':'')+
   (p.observationConflict?' Spätere Änderungen prüfen. Angezeigt wird der Journalbestand.':''))+'</p>':'';
 return meta+observation+opening+resultMarkup(p,model,esc,money)+economic+'<p class="position-detail-source">Kursquelle: '+quote+date+'</p>'+
   valuationEvidenceLabels(p).map(label=>'<p class="position-detail-note">'+esc(label)+'</p>').join('')+
   quoteCredit+positionChartTools(p,model,esc)+(needsOwnChart?'<div class="position-history-plot" role="status">Historische Daten werden geprüft …</div>':noMarketChart)+bookingHistory;
}
export async function loadPositionDetail(position,model,mount,{days=30,reuse=false,requestChart=false,fetcher=globalThis.fetch,esc,money,dateLabel}){
 const target=mount.querySelector('.position-history-plot');
 if(!target)return;
 const token=String(Number(mount.dataset.loadSequence||0)+1);
 mount.dataset.loadSequence=token;
 const isCurrent=()=>mount.isConnected&&target.isConnected&&mount.dataset.loadSequence===token;
 const render=history=>{
  if(!isCurrent())return;
  let {points,kind,currency='EUR',source='',fxPoints}=history;
  const crypto=position.kind==='crypto';
  const now=Date.now();
  const periods=observedPositionPeriods(points,history.periods,{crypto,now});
  const fallbackPeriod=periods.find(period=>typeof period==='number'&&period>=days)??periods.at(-1);
  if(history.savedMaximum)periods.push('max');
  const selected=periods.includes(days)?days:fallbackPeriod;
  if(selected==='max'&&history.savedMaximum){
   ({points,kind,currency,source,fxPoints}=history.savedMaximum);
  }
  if(selected!==undefined)points=filterHistoryByDays(points,selected,now);
  const windowStart=points[0].date,windowEnd=points.at(-1).date;
  const shortCoverage=selected===undefined;
  const toolbar=mount.querySelector('.position-period');
  if(toolbar?.querySelector){
   const presets=toolbar.querySelector('.position-period-presets');
   const extended=toolbar.querySelector('.position-period-extended');
   const popup=toolbar.querySelector('.position-period-more');
   if(!reuse){
    presets.innerHTML=renderChartPeriodButtons('market','data-position-range',selected,periods.filter(period=>typeof period==='number'&&period<=365));
    extended.innerHTML=renderChartPeriodButtons('market','data-position-range',selected,periods.filter(period=>period==='max'||period>365));
    popup.hidden=!securityKind(position)&&!extended.children.length;
   }
   syncChartPeriodButtons(toolbar,'data-position-range',selected);
   const summary=popup.querySelector('summary');
   const longLabel=extended.querySelector('[aria-pressed="true"]')?.textContent;
   summary.textContent=longLabel||'⋯';
   summary.setAttribute('aria-label',(longLabel?longLabel+' ausgewählt. ':'')+'Weitere Zeiträume und Kursdaten');
  }
  positionCharts.set(mount,history);
  if(kind==='market'){
   const projection=projectHistoricalPosition(model,position.id,{marketHistory:{points,currency,source,fxPoints,priceType:position.kind==='crypto'?'crypto-daily':'close'}});
   const valued=projection.rows.filter(r=>r.valueEURExact!==null);
   if(valued.length>=2&&!projection.partial){points=valued.map(r=>({date:r.date,totalEURExact:r.valueEURExact,detail:'Bestand '+r.quantityExact+' · Kurs '+r.priceExact+' '+position.currency+' · EUR-Faktor '+r.fxExact+' · '+r.source}));kind='historical-value';currency='EUR';}
  }
  const fmt=kind==='market'?x=>quoteCurrency(x,currency):money;
  const axisFormat=kind==='market'?x=>new Intl.NumberFormat(currency==='EUR'?'de-DE':'de-AT',{
   style:'currency',currency,notation:Math.abs(x)>=1000?'compact':'standard',
   maximumFractionDigits:Math.abs(x)<0.0001?8:Math.abs(x)<1?6:1
  }).format(x):undefined;
  const maximumGap=(crypto?2:6)*86400000;
  points=points.map((point,index)=>index>0&&Date.parse(point.date)-Date.parse(points[index-1].date)>maximumGap?
   {...point,breakBefore:true}:point);
  target.innerHTML='<div class="position-history-label">'+esc(kind==='market'?'Marktkurs je Einheit':kind==='historical-value'?'Historischer Positionswert (€)':'Gespeicherter Positionswert')+'</div>'+
   '<div class="position-history-chart chart-area">'+drawInteractiveChart(points,{money:fmt,esc,dateLabel,axisFormat,disjoint:points.some(point=>point.breakBefore)})+'</div>'+
   '<p class="position-detail-note">'+esc(kind==='market'?(source==='CSV (selbst geprüft)'?'CSV-Daten vom Nutzer übernommen, nicht unabhängig verifiziert. Kein persönlicher Renditeverlauf.':source+' · Marktpreis, nicht deine persönliche Rendite.'):kind==='historical-value'?source+' · damaliger Bestand × damaliger Kurs. Keine Rendite.':'Lokale Bewertungstagswerte inkl. Bestandsänderungen, keine bereinigte Rendite.')+'</p>'+
   (shortCoverage||selected>365||selected==='max'?'<p class="position-detail-note">Tatsächlich verfügbare Kurse: '+esc(dateLabel(windowStart))+' bis '+esc(dateLabel(windowEnd))+'. Fehlende Kurse werden nicht ergänzt.</p>':'');
  attachChartInteractions(target);
  if(source.startsWith('CoinPaprika')){
   const credit=document.createElement('a');credit.href='https://coinpaprika.com/';
   credit.textContent='Powered by CoinPaprika';credit.target='_blank';credit.rel='noopener noreferrer';
   credit.className='position-history-external';
   target.append(credit);
  }
 };
 const fallback=(message)=>{
  if(!isCurrent())return;
  target.innerHTML=collapsedHistory(message+(securityKind(position)?' Lokale Kurse kannst du über ⋯ importieren.':''),{esc,id:position.id,retry:true});
  if(position.kind==='crypto'&&/^[a-z0-9-]{2,100}$/.test(position.coinId||'')){
   const link=document.createElement('a');
   link.href='https://www.coingecko.com/en/coins/'+encodeURIComponent(position.coinId);
   link.target='_blank';link.rel='noopener noreferrer';
   link.className='position-history-external';
   link.textContent='Kursverlauf bei CoinGecko öffnen ↗';
   target.querySelector('.position-history-compact')?.append(link);
  }
 };
 try{
  if(reuse&&positionCharts.has(mount)){render(positionCharts.get(mount));return;}
  positionCharts.delete(mount);
  const periods=availablePositionPeriods(position,model);
  const session=model.csvSessionHistories?.[position.id];
  if(session){render({...session,periods});return;}
  const imported=importedHistoryForPeriod(model,position,'max');
  const local=imported?.points.length>=2?{...imported,periods}:null;
  const requestedWindow=days==='max'?30:days;
  if(marketHistoryCapability(position,model.settings)&&
     (!local||filterHistoryByDays(local.points,requestedWindow).length<2)){
   // Opening a local wallet proof must never initiate a quote request.
   if(position.wallet?.enabled&&!requestChart&&!reuse){
    target.innerHTML='<button type="button" class="btn outline" data-action="retry-price-chart" data-id="'+esc(position.id)+'">Kursverlauf abrufen</button>';
    return;
   }
   const nativePeriods=availablePositionPeriods(position,{settings:model.settings});
   const widest=nativePeriods.includes(1826)?1826:365;
   try{
    const history=await fetchPositionMarketHistory(position,model.settings,widest,fetcher);
    if(!local||filterHistoryByDays(history.points,requestedWindow).length>=2){
     render({...history,periods:nativePeriods,savedMaximum:local&&periods.includes('max')?local:null});
     return;
    }
   }catch(error){
    if(!local)throw error;
   }
  }
  if(local){render(local);return;}
  fallback('Keine bestätigte Kursquelle eingerichtet.');
 }catch(error){fallback(safeHistoryError(error,{security:securityKind(position)}));}
}
