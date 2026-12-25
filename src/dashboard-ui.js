import {settlementView} from './csv-holdings.js';
import {positionValueLabel,aggregateValuePresentation} from './quote-quality.js';
import {cashTermsAccountHint,isCashAccount,simpleCashHolding} from './cash-terms-ui.js';
import {historicalWealthView} from './historical-portfolio-value.js';
import {signedPositionValueExact} from './fx-state.js';
import {units,exact} from './decimal.js';
import {exactQuantityLabel,calendarDateLabel,compactMoney as compactAmount,euroFormatter,svg} from './format.js';
import {accountAllocation,renderAccountAllocation} from './allocation-ui.js';
/** Presentation-only dashboard helpers. Never imply performance when only wealth history exists. */
export {compactAmount};
export const hasOverviewPortfolioData=model=>model.positions.length>0||model.bookings.length>0;

// Display the exact wealth difference; this is not a return calculation.
export function wealthChangePresentation(wealth, samples, money, dateLabel, {period=false,coverageDays=[]}={}) {
  let comparable=samples;
  const broken=wealth.basis==='reconstructed'&&samples.some((s,i)=>i>0&&s.breakBefore);
  if(broken&&!period){const boundary=samples.findLastIndex((s,i)=>i>0&&s.breakBefore);comparable=samples.slice(boundary);}
  const firstDate=samples[0]?.date;
  const gapInPeriod=wealth.basis==='reconstructed'&&firstDate&&coverageDays.some(day=>day.date>=firstDate&&day.totalEURExact===null);
  const partial=period&&(samples.some(s=>s.valuationStatus==='partial')||gapInPeriod);
  const usable=!partial&&['observed','reconstructed'].includes(wealth.basis)&&comparable.length>=2&&!(period&&broken);
  const previous=usable?(period||wealth.basis==='reconstructed'?comparable[0]:comparable.at(-2)):null,latest=usable?comparable.at(-1):null;
  const delta=usable?exact(units(latest.totalEURExact??latest.total)-units(previous.totalEURExact??previous.total)):null;
  const foot=delta!==null?dateLabel(previous.date)+' – '+dateLabel(latest.date)+' · inkl. Geldflüsse · keine Rendite':
    partial?'Gewählter Zeitraum enthält einen unvollständig bewerteten Bewertungstag.':
    wealth.basis==='partial'?'Teilportfolio: vollständige Bestands-, Kurs- oder FX-Nachweise fehlen.':
    period&&broken?'Gewählter Zeitraum nicht durchgehend vergleichbar belegt.':
    samples.length?'Ein weiterer vergleichbar belegter Zeitpunkt fehlt.':wealth.reason;
  return {value:delta===null?'–':(units(delta)>0n?'+':'')+money(Number(delta)),note:foot,delta};
}

export function renderSummaryTiles(model, money, valueEUR, esc, dateLabel, wealth=historicalWealthView(model)) {
  const data = model.positions;
  const partitions = [
    {title:'Wertpapiere',items:data.filter(p=>['etf','stock','fund','other'].includes(p.kind)),unit:'Positionen'},
    {title:'Guthaben',items:data.filter(p=>p.kind==='cash'),unit:'Guthabenpositionen'},
    {title:'Kryptowährungen',items:data.filter(p=>p.kind==='crypto'),unit:'Coin-Positionen'}
  ];
  const tiles = partitions.map(section => {
    const total = section.items.reduce((sum,p)=>sum+valueEUR(p),0);
    const view=aggregateValuePresentation(section.items,total,money);
    const note = section.items.length+' '+section.unit+(view.note?' · '+view.note:'');
    return [section.title,view.value,note];
  });
  const change=wealthChangePresentation(wealth,wealth.samples,money,dateLabel);
  tiles.push(['Veränderung',change.value,change.note]);
  return tiles.map(([label,value,foot]) =>
    '<div class="stat"><div class="stat-label">'+esc(label)+'</div><div class="stat-value">'+esc(value)+'</div><div class="stat-hint">'+esc(foot)+'</div></div>'
  ).join('');
}

function accountPalette(positions){
 const totals=new Map();
 let net=0n;
 for(const p of positions){
  const raw=signedPositionValueExact(p);
  if(raw===null)continue;
  const value=units(raw);
  totals.set(p.kind,(totals.get(p.kind)??0n)+value);
  net+=value;
 }
 let leader='other',highest=0n;
 if(net>0n){
  for(const kind of ['etf','stock','fund','crypto','cash','other']){
   const value=totals.get(kind)??0n;
   if(value>highest){highest=value;leader=kind;}
  }
 }
 return ['stock','fund'].includes(leader)?'etf':leader;
}

function accountMark(name,palette,esc){
 return '<span class="provider-mark" data-asset-kind="'+palette+'" aria-hidden="true" data-letter="'+esc(Array.from(name.trim())[0]?.toLocaleUpperCase('de')||'')+'"></span>';
}

export function renderProviderAccounts(model, formatMoney, valueEUR, esc, expanded=new Set(),expandedPositions=new Set(),holdingsAction=()=>'',mask=null,keys=[]) {
  if(!model.providers.length){
    const intro='Deine Konten und Depots erscheinen hier, sobald du eine Position erfasst oder Daten importierst.';
    return hasOverviewPortfolioData(model)?'<p class="empty-note provider-empty-note">'+intro+'</p>':
      '<div class="portfolio-start-card"><p>'+intro+'</p><ul>'+
      '<li>'+svg('bank',18)+'<div><strong>Anbieter &amp; Konten</strong><span>Alle deine Banken, Broker und Wallets zentral gebündelt.</span></div></li>'+
      '<li>'+svg('positions',18)+'<div><strong>Positionen und Bestände</strong><span>Deine Positionen nach Konten und Depots gegliedert.</span></div></li>'+
      '<li>'+svg('asset-stock',18)+'<div><strong>Aktuelle Bewertung</strong><span>Werte und Entwicklung deiner Positionen im Überblick.</span></div></li>'+
      '</ul></div>';
  }
  const positionsByAccount=new Map();
  for(const position of model.positions){
    if(!positionsByAccount.has(position.accountId))positionsByAccount.set(position.accountId,[]);
    positionsByAccount.get(position.accountId).push(position);
  }
  // Only anonymous row numbers enter the masked DOM. Keep disclosure state in memory.
  const key=id=>mask?keys.push(id)-1:esc(id);
  const money=mask?()=>mask:formatMoney;
  return model.providers.map((provider,index)=>{
    const providerName=mask?'Anbieter '+(index+1):provider.name;
    const accounts=model.accounts.filter(a=>a.providerId===provider.id).map((account,i)=>({
      account:mask?{...account,name:'Konto '+(i+1),cashTerms:null}:account,positions:positionsByAccount.get(account.id)||[]
    }));
    const populated=accounts.filter(row=>row.positions.length);
    const empty=accounts.filter(row=>!row.positions.length);
    const onlyAccount=populated.length===1?populated[0]:null;
    const summaryAccount=onlyAccount&&!onlyAccount.account.cashTerms&&(
      ['securities','wallet','exchange'].includes(onlyAccount.account.type)||
      onlyAccount.positions.every(position=>position.kind==='crypto')
    )?onlyAccount.account:null;
    const items=populated.flatMap(row=>row.positions);
    const providerTotal=items.reduce((sum,p)=>sum+valueEUR(p),0);
    const providerView=aggregateValuePresentation(items,providerTotal,money);
    const updates=mask?[]:items.flatMap(p=>[p.updatedAt,p.quoteFetchedAt,p.balanceObservedAt]).filter(value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)).map(Date.parse).filter(Number.isFinite);
    const latest=updates.length?new Intl.DateTimeFormat('de-AT',{dateStyle:'medium',timeStyle:'short'}).format(Math.max(...updates)):'';
    const status=providerView.missing?'Bewertung offen':items.some(p=>p.priceStatus)?'Kurse prüfen':latest?'Aktualisiert':'Stand unbekannt';
    const positionCount=count=>count+(count===1?' Position':' Positionen');
    const accountPositionsAction=account=>'<button class="link-button" type="button" data-action="view-account" data-id="'+key(account.id)+'" aria-label="Positionen von '+esc(account.name)+' anzeigen">Positionen →</button>';
    let providerNote=accounts.length+(accounts.length===1?' Konto':' Konten');
    if(summaryAccount)providerNote=summaryAccount.name+' · '+positionCount(items.length);
    else if(items.length&&!accounts.every(({account,positions})=>simpleCashHolding(account,positions)))providerNote+=' · '+positionCount(items.length);
    const evidence=p=>!mask&&p.observation?'<small>'+esc('Stand '+calendarDateLabel(p.observation.asOf)+
     (p.observationConflict?' · Journalbestand prüfen':p.journalQuantity?' · Historie und Einstand offen':''))+'</small>':'';
    const rows=populated.map(({account,positions})=>{
      const cash=simpleCashHolding(account,positions);
      if(cash){
        const id=key(cash.id),opened=expandedPositions.has(cash.id),balance=cash.cashOpenFrom?'Kontostand offen':money(Number(cash.quantityExact??cash.quantity),cash.currency);
        return '<details class="provider-account provider-position-accordion simple-cash-account" data-asset-kind="cash" data-position-id="'+id+'"'+(opened?' open':'')+'>'+
          '<summary class="provider-holding" aria-label="'+esc(account.name)+': Kontodetails '+(opened?'einklappen':'aufklappen')+'"><span class="simple-cash-label"><strong>'+accountMark(account.name,mask?'other':accountPalette(positions),esc)+esc(account.name)+'</strong>'+
          (mask?'':'<small>'+esc(cash.currency)+(cash.archived?' · Archiviert':'')+'</small>'+evidence(cash)+(cashTermsAccountHint(account,esc)||'<span class="liquidity-status liquidity-unknown">Verfügbarkeit nicht hinterlegt</span>'))+'</span>'+
          '<span class="provider-holding-right"><strong>'+esc(balance)+'</strong><span class="provider-position-chevron" aria-hidden="true"></span></span></summary>'+
          (cash.cashOpenFrom?'<p class="small-help">Journalteilbetrag '+esc(money(Number(cash.quantityExact),cash.currency))+'. Offene Geldbewegungen mit dem Kontoauszug abgleichen.</p>':'')+
          (cash.currency!=='EUR'?'<p class="small-help">Bewertung: '+esc(aggregateValuePresentation(positions,valueEUR(cash),money).value)+'</p>':'')+
          '<div class="simple-cash-actions settings-actions"><button type="button" class="btn outline" data-action="check-cash-balance" data-id="'+id+'">Kontostand prüfen</button>'+
          (account.type==='savings'?'<button type="button" class="btn outline" data-action="cash-interest" data-id="'+id+'">Zinsen buchen</button>':'')+
          (cash.currency==='EUR'?'<button type="button" class="btn outline" data-action="cash-move" data-id="'+id+'">Umbuchen</button>':'')+
          '<button type="button" class="btn outline" data-action="edit-account" data-id="'+key(account.id)+'">Konditionen bearbeiten</button></div>'+
          '<button type="button" class="link-button asset-jump">Position ansehen</button></details>';
      }
      const palette=mask?'other':accountPalette(positions);
      const allocation=accountAllocation(positions,valueEUR,{depot:account.type==='securities'});
      const holdings=positions.map((p,i)=>{
        const name=mask?'Position '+(i+1):p.name;
        const share=mask?null:allocation.shares.get(p);
        const quantity=mask??(exactQuantityLabel(p.quantityExact??p.quantity)+' '+(p.symbol||(p.kind==='cash'?p.currency:'Stk.')));
        const value=positionValueLabel(p,valueEUR(p),money);
        const label=[name,...(mask?['Menge und Wert verdeckt']:[quantity,value,share.name]),'Position ansehen'].join(' · ');
        return '<button type="button" class="provider-holding has-account-allocation asset-jump" data-position-id="'+key(p.id)+'" data-asset-kind="'+esc(p.kind)+'" aria-label="'+esc(label)+'">'+
         '<span class="provider-holding-name">'+esc(name)+'<small>'+esc(quantity)+'</small>'+evidence(p)+'</span>'+
         '<span class="provider-holding-right"><strong>'+esc(value)+'</strong>'+renderAccountAllocation(share,esc)+'</span></button>';
      }).join('');
      let head='';
      if(account!==summaryAccount){
        const accountView=aggregateValuePresentation(positions,positions.reduce((n,p)=>n+valueEUR(p),0),money);
        head='<div class="provider-account-head"><div><strong>'+accountMark(account.name,palette,esc)+esc(account.name)+'</strong><small>'+positionCount(positions.length)+'</small>'+cashTermsAccountHint(account,esc)+'</div>'+
          '<span class="aggregate-account-value"><strong>'+esc(accountView.value)+'</strong></span>'+accountPositionsAction(account)+'</div>'+
          (accountView.note?'<p class="aggregate-account-note">'+esc(accountView.note)+'</p>':'');
      }
      const allocationNote=allocation.note?'<p class="account-allocation-note">'+esc(allocation.note)+'</p>':'';
      return '<div class="provider-account">'+head+allocationNote+'<div class="provider-holdings" data-asset-kind="'+palette+'">'+holdings+'</div>'+(mask?'':holdingsAction(account))+'</div>';
    }).join('');
    const emptyRows=empty.map(({account})=>{
      const name='<strong>'+accountMark(account.name,'other',esc)+esc(account.name)+'</strong>',terms=cashTermsAccountHint(account,esc);
      if(isCashAccount(account))return '<div class="provider-account"><div class="provider-holding provider-empty-cash-card">'+
        '<span class="simple-cash-label">'+name+(mask?'':'<small>'+esc(account.currency)+'</small>')+terms+'</span>'+
        '<small class="provider-empty-cash-status">Kein Bestand erfasst</small></div>'+accountPositionsAction(account)+'</div>';
      return '<div class="provider-empty-account"><div>'+name+terms+'</div><small>Kein Bestand erfasst</small>'+accountPositionsAction(account)+(mask?'':holdingsAction(account))+'</div>';
    }).join('');
    const open=expanded.has(provider.id)?' open':'';
    return '<details class="provider-accordion" data-provider-id="'+key(provider.id)+'"'+open+'>'+
      '<summary class="provider-row"><div class="provider-l">'+accountMark(providerName,mask?'other':accountPalette(items),esc)+
      '<div><div class="provider-name">'+esc(providerName)+'</div><div class="provider-caption"><span class="provider-note">'+esc(providerNote)+'</span>'+(items.length&&!mask?' · '+status:'')+'</div></div></div>'+
      '<span class="provider-total">'+esc(providerView.value)+'</span><span class="provider-chevron" aria-hidden="true"></span>'+(providerView.note?'<span class="aggregate-provider-note">'+esc(providerView.note)+'</span>':'')+'</summary>'+
      '<div class="provider-detail">'+(latest?'<p class="small-help">Letzte Aktualisierung einer Position · '+esc(latest)+'</p>':'')+((rows+emptyRows)||'<p class="small-help">Noch keine Konten angelegt.</p>')+'</div></details>';
  }).join('');
}

function eurAxisLabels(values){
 const magnitude=Math.max(...values.map(Math.abs));
 const divisor=magnitude>=1e9?1e9:magnitude>=1e6?1e6:1;
 const unit=divisor===1e9?' Mrd. €':divisor===1e6?' Mio. €':' €';
 const notation=magnitude>0&&magnitude<.01?'scientific':'standard';
 const distinct=new Set(values).size;
 if(divisor===1&&notation==='standard'){
  const labels=values.map(value=>euroFormatter.format(value));
  if(new Set(labels).size===distinct)return labels;
 }
 for(let digits=3;digits<=15;digits++){
  const formatter=new Intl.NumberFormat('de-DE',{notation,maximumSignificantDigits:digits});
  const labels=values.map(value=>formatter.format(value/divisor)+unit);
  if(new Set(labels).size===distinct)return labels;
 }
 const formatter=new Intl.NumberFormat('de-DE',{notation,maximumSignificantDigits:17});
 return values.map(value=>formatter.format(value/divisor)+unit);
}

// Project the already replayed journal for the EUR line only. Never feed
// this display series into performance, flows or the journal itself.
export function balanceChartView(wealth,model,show,basis='auto'){
 const visible=settlementView(model,show);
 if(visible===model)return wealth;
 const ids=new Set(visible.positions.map(p=>p.id));
 const hidden=new Set(model.positions.filter(p=>!ids.has(p.id)).map(p=>p.id));
 const days=wealth.projection.days.map(day=>{
  const components=day.components.filter(c=>!hidden.has(c.positionId));
  const missing=day.missing.filter(c=>!hidden.has(c.positionId));
  const complete=components.length>0&&!missing.length;
  const known=complete||components.some(c=>c.quantityExact!=='0');
  const sum=known?exact(components.reduce((n,c)=>n+units(c.valueEURExact),0n)):null;
  return {date:day.date,components,missing,totalEURExact:complete?sum:null,partialEURExact:sum,coverage:complete?'reconstructed':'partial'};
 });
 const partial=basis==='partial'||!days.some(d=>d.totalEURExact!==null);
 const samples=[];
 for(const day of days){
  const totalEURExact=partial?day.partialEURExact:day.totalEURExact;
  if(totalEURExact===null)continue;
  const prev=samples.at(-1);
  const breakBefore=!!prev&&(Date.parse(day.date)-Date.parse(prev.date)!==864e5||day.missing.length>0||prev.missing.length>0);
  samples.push({...day,totalEURExact,breakBefore,detail:day.missing.length?'Bekannte Teilsumme':''});
 }
 return {samples,projection:{days},basis:partial?'partial':'reconstructed'};
}

function coverageLabel(s){
 if(s.estimated)return s.detail;
 if(s.coverage==='partial'||s.detail?.startsWith('Bekannte Teilsumme')){
  const price=s.missing?.some(item=>/kurs|bewertung fehlt/i.test(item.reason));
  return 'Bekannte Teilsumme · '+(price?'historische Kurse unvollständig':'Daten unvollständig');
 }
 if(s.evidenceKind==='checkpoint')return 'Einzelner Kontrollpunkt';
 if(s.coverage==='reconstructed')return s.scopeLabel||'';
 return [...new Set(String(s.detail||'').split(' · ').map(v=>v.trim().replace(/\s+/g,' ')).filter(Boolean))].slice(0,1).join('');
}

export function drawInteractiveChart(samples,{money,esc,dateLabel,axisFormat=compactAmount,comparison=null,comparisonLabel='Kapitalreferenz',comparisonNote='Startvermögen + Nettozuflüsse im Zeitraum. Seit Beginn netto eingezahltes Kapital und Einstandswerte sind eigene Größen.',disjoint=false,display='auto',estimates=[],connectObservations=false,edgeDates=false,axisDateLabel=dateLabel,chartLabel="Interaktiver Vermögensverlauf. Pfeiltasten links und rechts zeigen Bewertungen.",preserveDates=null}){
 if(!samples?.length)return '<p class="chart-zero">Für den Verlauf fehlen historische Kurse oder Bestandsnachweise.</p>';
 // Inspect consecutive calendar days before decimation, not sampled pixels.
 if(edgeDates){
  samples=samples.map((row,i)=>{
   const prev=samples[i-1];
   if(!prev||Date.parse(row.date)-Date.parse(prev.date)===864e5&&![row,prev].some(x=>x.coverage==='partial'))return row;
   disjoint=true;
   return {...row,breakBefore:true};
  });
 }
 if(estimates.length){
  // Merge only into this local drawing copy. Include extrema in the axes and
  // place each estimate by its actual date, never by a pixel midpoint.
  const extra=estimates.map(e=>{
   const anchors=new Set((e.anchors??[e]).map(a=>calendarDateLabel(a.before)+'–'+calendarDateLabel(a.after)));
   const interval=anchors.size===1?[...anchors][0]:'mehrere Kursintervalle';
   return {...e,estimated:true,detail:'Grafisch geschätzt · '+interval};
  });
  samples=[...samples,...extra].sort((a,b)=>a.date.localeCompare(b.date));
  disjoint=true;
 }
 const single=samples.length===1;
 const checkpoint=s=>s.evidenceKind==='checkpoint';
 const times=samples.map(s=>Date.parse(s.date));
 if(times.some((t,i)=>!Number.isFinite(t)||i>0&&t<times[i-1]))return '<p class="chart-zero">Datumsangaben für das Diagramm nicht verfügbar.</p>';
 const firstTime=times[0],timeSpan=times.at(-1)-firstTime;
 const step=Math.max(1,Math.ceil(samples.length/140));
 const steps=comparison?.filter(point=>point.capitalStep)??[];
 const pins=new Set(steps.map(s=>s.date));
 const sampled=samples.filter((s,i)=>s.estimated||checkpoint(s)||samples[i-1]?.estimated||samples[i+1]?.estimated||
  pins.has(s.date)||i===0||i===samples.length-1||i%step===0||preserveDates?.has(s.date)||disjoint&&(s.breakBefore||samples[i+1]?.breakBefore));
 const values=sampled.map(s=>Number(s.totalEURExact??s.total??NaN));
 if(values.some(x=>!Number.isFinite(x)))return '<p class="chart-zero">Diagrammwerte nicht verfügbar.</p>';
 const compared=comparison?new Map(comparison.map(x=>[x.date,Number(x.total)])):null;
 const capital=comparison?.[0]?.capitalStep!==undefined;
 if(capital){
  let index=0;
  for(const sample of sampled){
   while(index+1<comparison.length&&comparison[index+1].date<=sample.date)index++;
   if(sample.date>=comparison[0].date&&sample.date<=comparison.at(-1).date)compared.set(sample.date,comparison[index].total);
  }
 }
 const second=compared&&(capital||sampled.every(s=>Number.isFinite(compared.get(s.date))))?
  sampled.map(s=>compared.get(s.date)):null;
 const bounds=second?[...values,...second.filter(Number.isFinite),...steps.map(s=>s.total)]:values;
 const lo=Math.min(...bounds),hi=Math.max(...bounds);
 const magnitude=Math.max(Math.abs(hi),Math.abs(lo));
 const span=Math.max(hi-lo,magnitude*.055,magnitude?Number.MIN_VALUE:1);
 const yMin=lo-span*.30,yMax=hi+span*.20,range=yMax-yMin;
 const width=600,height=180,pad=5;
 const xPad=edgeDates?0:pad;
 const points=sampled.map((s,i)=>({
   x:timeSpan?xPad+(Date.parse(s.date)-firstTime)/timeSpan*(width-xPad*2):width/2,
   y:pad+(yMax-values[i])/range*(height-pad*2),
   value:(s.estimated?'≈ ':'')+money(values[i]),date:dateLabel(s.date),...(s.detail?{detail:edgeDates?coverageLabel(s):String(s.detail)}:{})
 }));
 const coords=p=>p.x.toFixed(2)+' '+p.y.toFixed(2);
 const solid=[],dashed=[];
 let lastDashed=-1;
 for(let i=0;i<sampled.length;i++){
  const row=sampled[i],previous=sampled[i-1];
  if(!row.estimated){
   const connected=previous&&!previous.estimated&&!checkpoint(previous)&&!checkpoint(row)&&!(disjoint&&row.breakBefore);
   solid.push((connected?'L':'M')+coords(points[i]));
  }
  if(previous&&(row.estimated||previous.estimated)&&!checkpoint(row)&&!checkpoint(previous)&&
     Date.parse(row.date)-Date.parse(previous.date)===864e5){
   if(lastDashed!==i-1)dashed.push('M'+coords(points[i-1]));
   dashed.push('L'+coords(points[i]));lastDashed=i;
  }
 }
 const path=solid.join(' ');
 const links=[];
 if(display!=='points'&&(connectObservations||sampled.length<=8)){
  for(let i=1;i<sampled.length;i++){
   const pair=[sampled[i-1],sampled[i]];
   if(edgeDates||Date.parse(pair[1].date)-Date.parse(pair[0].date)!==864e5||!pair.every(s=>s.evidenceKind==='observed'&&(connectObservations||['observed','manual'].includes(s.valuationStatus))))continue;
   links.push('M'+points[i-1].x+' '+points[i-1].y+' L'+points[i].x+' '+points[i].y);
  }
 }
 // Capital has its own timeline. Never synthesize a price on a flow day.
 const capitalY=value=>(pad+(yMax-value)/range*(height-pad*2)).toFixed(2);
 const capitalX=date=>(xPad+(Date.parse(date)-firstTime)/timeSpan*(width-xPad*2)).toFixed(2);
 const comparePath=second&&capital&&timeSpan?
  'M'+capitalX(comparison[0].date)+' '+capitalY(comparison[0].total)+steps.map(s=>' H'+capitalX(s.date)+' V'+capitalY(s.total)).join('')+
  ' H'+capitalX(comparison.at(-1).date):second?points.map((p,i)=>(i?'L':'M')+p.x.toFixed(2)+' '+(pad+(yMax-second[i])/range*(height-pad*2)).toFixed(2)).join(' '):'';
 if(second)points.forEach((p,i)=>{if(Number.isFinite(second[i]))p.compareValue=comparisonLabel+': '+money(second[i]);});
 const fill=path+' L'+points.at(-1).x.toFixed(2)+' '+height+' L'+points[0].x.toFixed(2)+' '+height+' Z';
 const series=esc(JSON.stringify(points));
 const estimatedPoints=points.filter((_,i)=>sampled[i].estimated);
 const ticks=[yMax,(yMax+yMin)/2,yMin];
 // Labels only: bounds, tick positions, exact point values and custom currency
 // or unit formatters retain their existing calculations and contracts.
 const tickLabels=axisFormat===compactAmount?eurAxisLabels(ticks):ticks.map(v=>axisFormat(v));
 const labels=tickLabels.map(label=>'<span>'+esc(label)+'</span>').join('');
 const axis='<div class="chart-x-labels"><span>'+esc(axisDateLabel(sampled[0].date))+'</span><span>'+esc(axisDateLabel(sampled.at(-1).date))+'</span></div>';
 return '<div class="chart-interactive"><div class="chart-y-labels" aria-hidden="true">'+labels+'</div>'+
 '<div class="chart-plot" role="group" tabindex="0" aria-label="'+esc(chartLabel)+'" data-chart-points="'+series+'">'+
 '<svg viewBox="0 0 '+width+' '+height+'" preserveAspectRatio="none" aria-hidden="true" focusable="false">'+
 [5,90,175].map(y=>'<line x1="0" x2="'+width+'" y1="'+y+'" y2="'+y+'" stroke="#e5eee6" class="series-grid" stroke-dasharray="4 6"/>').join('')+
 (single||disjoint||display!=='auto'?'':'<path d="'+fill+'" fill="#e8f2ea" class="series-area"/>')+(single||!path||display==='points'?'':'<path d="'+path+'" fill="none" stroke="#3b8659" class="series-line" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>')+
 (links.length?'<path class="series-observation-link" d="'+links.join(' ')+'" stroke-dasharray="4 4" vector-effect="non-scaling-stroke"/>':'')+
 (disjoint||display==='points'?points.map((p,i)=>sampled[i].estimated||i===points.length-1?'':'<path d="M'+p.x+' '+p.y+'h0" class="series-dot series-observation" stroke-linecap="round" stroke-width="6" vector-effect="non-scaling-stroke"/>').join(''):'')+
 (display==='points'||!dashed.length?'':'<path d="'+dashed.join(' ')+'" fill="none" stroke="#637089" class="series-estimate" stroke-width="2.5" stroke-dasharray="5 4" vector-effect="non-scaling-stroke"/>')+
 estimatedPoints.map(p=>'<circle cx="'+p.x+'" cy="'+p.y+'" r="3" class="series-estimate" fill="white" stroke="#637089" stroke-width="2" vector-effect="non-scaling-stroke"/>').join('')+
 (comparePath?'<path d="'+comparePath+'" fill="none" stroke="#708c9a" stroke-dasharray="7 5" stroke-width="2.5" vector-effect="non-scaling-stroke"/>':'')+
 (sampled.at(-1).estimated?'':'<path d="M'+points.at(-1).x+' '+points.at(-1).y+'h0" class="series-dot'+(!single&&(display==='points'||disjoint)?' series-observation':'')+'" stroke-linecap="round" stroke-width="8" vector-effect="non-scaling-stroke"/>')+'</svg>'+
 '<span class="chart-cursor hidden" aria-hidden="true"></span><div class="chart-tooltip hidden" role="status"></div></div>'+axis+
 (comparePath&&comparisonNote?'<p class="small-help">'+esc(comparisonNote)+'</p>':'')+'</div>';
}

export function attachChartInteractions(container) {
 const plot=container.querySelector('.chart-plot');
 if(!plot)return;
 const points=JSON.parse(plot.dataset.chartPoints||'[]');
 if(!points.length)return;
 const cursor=plot.querySelector('.chart-cursor'),tip=plot.querySelector('.chart-tooltip');
 let active=points.length-1, touched=false;
 function select(index) {
   active=Math.min(points.length-1,Math.max(0,index));
   const point=points[active];
   cursor.style.left=(point.x/600*100)+'%';
   cursor.style.top=(point.y/180*100)+'%';
   const percent=point.x/600*100;
   tip.style.left=percent+'%';
   // Proportional anchoring keeps either edge inside the plot, including after
   // resize, without measuring layout on every pointer movement.
   tip.style.transform='translateX(-'+percent+'%)';
   tip.replaceChildren();
   const date=document.createElement('span'),value=document.createElement('strong');
   date.textContent=point.date;value.textContent=point.value;
   tip.append(date,value);
   if(point.compareValue){
    const comparison=document.createElement('span');
    comparison.dataset.chartComparisonValue='';
    comparison.textContent=point.compareValue;
    const pair=document.createElement('span');
    pair.append(value,' · ',comparison);tip.append(pair);
   }
   const details=document.createElement('div');details.className='chart-tooltip-detail';
   if(point.detail&&point.detail!=='Erfasster Kontrollpunkt, keine interpolierte Tagesbewertung'){
    const extra=document.createElement('span');extra.textContent=point.detail;details.append(extra);
   }
   if(details.children.length){details.tabIndex=0;details.setAttribute('aria-label','Details zum Diagrammpunkt');tip.append(details);}
   cursor.classList.remove('hidden');tip.classList.remove('hidden');
 }
 function nearest(event) {
   if(event.target.closest?.('.chart-tooltip'))return;
   const bounds=plot.getBoundingClientRect();
   const percent=Math.max(0,Math.min(1,(event.clientX-bounds.left)/bounds.width));
   const x=percent*600;
   let index=0;
   for(let i=1;i<points.length;i++)if(Math.abs(points[i].x-x)<=Math.abs(points[index].x-x))index=i;
   select(index);
 }
 plot.addEventListener('pointermove',event=>{if(event.pointerType!=='touch')nearest(event);});
 plot.addEventListener('pointerdown',event=>{if(event.pointerType==='touch')touched=true;nearest(event);});
 plot.addEventListener('click',nearest);
 plot.addEventListener('pointerleave',()=>{if(!touched&&!plot.contains(document.activeElement)){cursor.classList.add('hidden');tip.classList.add('hidden');}});
 plot.addEventListener('focus',()=>select(active));
 plot.addEventListener('keydown',event=>{
   if(event.target!==plot){
     // Keep keyboard scrolling in the focused detail box; reaching its end
     // must not move the surrounding page or select another financial point.
     const details=tip.querySelector('.chart-tooltip-detail');
     if(event.target===details&&['Home','End','ArrowUp','ArrowDown','PageUp','PageDown'].includes(event.key)){
       event.preventDefault();
       if(event.key==='Home')details.scrollTop=0;
       else if(event.key==='End')details.scrollTop=details.scrollHeight;
       else details.scrollTop+=(['ArrowUp','PageUp'].includes(event.key)?-1:1)*(event.key.startsWith('Page')?details.clientHeight:40);
     }
     return;
   }
   if(['ArrowLeft','ArrowRight','Home','End'].includes(event.key)){
     event.preventDefault();
     select(event.key==='Home'?0:event.key==='End'?points.length-1:active+(event.key==='ArrowRight'?1:-1));
   }
 });
}
