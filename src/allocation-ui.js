/** Interaktives, rein lokales Allokationsdiagramm ohne Chart-Bibliothek. */
import {assetKey} from './assets.js';
import {signedPositionValueExact} from './fx-state.js';
import {units,exact} from './decimal.js';
import {compactMoney} from './format.js';
import {hasMissingPositionValue,automaticValuationConfirmed} from './quote-quality.js';
const shareFormat=new Intl.NumberFormat('de-AT',{maximumFractionDigits:1});
export function formatAllocationShare(value){
 if(value>0&&value<.1)return '< 0,1 %';
 return shareFormat.format(value)+' %';
}
/** Read-only account weights. Unknown assets never turn known peers into 100%.
 * Liabilities are separate from positive assets; archive is presentation only. */
export function accountAllocation(positions,valueEUR,{depot=false,now=Date.now()}={}){
 const basis=depot?'Anteil am Depot':'Anteil am Konto';
 const rows=positions.map(position=>{
  if(position.valuationMode==='excluded')return {position,value:null,reason:'Nicht doppelt summiert'};
  if(position.valuationMode==='liability')return {position,value:null,reason:'Verbindlichkeit · keine Anlagengewichtung'};
  const value=valueEUR(position);
  if(hasMissingPositionValue(position)||typeof value!=='number'||!Number.isFinite(value))
   return {position,value:null,reason:'EUR-Bewertung fehlt',missing:true};
  if(value<0)return {position,value:null,reason:'Negativer Wert · keine Anlagengewichtung'};
  return {position,value,review:!automaticValuationConfirmed(position,now)};
 });
 const missing=rows.some(r=>r.missing),gross=rows.reduce((sum,r)=>sum+(r.value??0),0);
 const usable=!missing&&Number.isFinite(gross)&&gross>0;
 const review=rows.some(r=>r.review);
 const note=missing?'Gewichtung unvollständig: EUR-Bewertung fehlt.':'';
 return {basis,note,shares:new Map(rows.map(row=>{
  const percent=usable&&row.value!==null?100*(row.value/gross):null;
  const label=percent===null?'–':formatAllocationShare(percent);
  const reason=row.reason||(missing?'Gewichtung unvollständig':!usable?'Kein positiver Gesamtwert':'');
  return [row.position,{percent,label,name:basis+': '+(percent===null?'nicht verfügbar · '+reason:label)+(percent!==null&&review?' · nach gespeicherten Bewertungen':'')}];
 }))};
}
/** Same economic asset across accounts. Name-based register keys are local to a position. */
function concentrationKey(position){
 const key=assetKey(position);
 if(key.startsWith('security:isin:')){
  // The asset register also accepts legacy format-only identifiers.
  const isin=position.isin.trim().toUpperCase();
  const digits=/^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(isin)?isin.replace(/[A-Z]/g,c=>String(c.charCodeAt(0)-55)):null;
  if(digits&&[...digits].reverse().reduce((sum,d,i)=>{
   const n=Number(d)*(i%2?2:1);return sum+(n>9?n-9:n);
  },0)%10===0)return key;
 }
 if(key.startsWith('fiat:'))return key;
 if(position.kind==='crypto'&&(position.wallet?.enabled||String(position.coinId??'').trim())){
  if(key==='crypto:btc-hd:native')return 'crypto:btc:native';
  return key;
 }
 return 'position:'+position.id;
}

export function instrumentAllocation(positions,{includeZero=false}={}){
 const groups=new Map();
 let gross=0n,liabilities=0n,unknownLiabilities=0,missing=0;
 for(const p of positions){
  if(p.valuationMode==='excluded')continue;
  const raw=hasMissingPositionValue(p)?null:signedPositionValueExact(p);
  const value=raw===null?null:units(raw);
  if(p.valuationMode==='liability'||(value!==null&&value<0n)){
   if(value===null)unknownLiabilities++;
   else liabilities+=value;
   continue;
  }
  if(value===0n&&!includeZero)continue;
  const key=concentrationKey(p);
  const group=groups.get(key)??{key,name:p.kind==='cash'?p.currency+'-Guthaben':p.name,known:0n,missing:0,members:[]};
  group.members.push({position:p,value:raw});
  if(value===null){group.missing++;missing++;}
  else{group.known+=value;gross+=value;}
  groups.set(key,group);
 }
 const rows=[...groups.values()].sort((a,b)=>Number(Boolean(a.missing))-Number(Boolean(b.missing))
  ||(a.known>b.known?-1:a.known<b.known?1:a.key.localeCompare(b.key)));
 return {missing,liabilities:exact(liabilities),unknownLiabilities,rows:rows.map(g=>({
  key:g.key,name:g.name,identity:g.key.startsWith('security:isin:')?g.key.slice('security:isin:'.length).toUpperCase():'',members:g.members,value:g.missing?null:exact(g.known),
  percent:missing||!gross?null:100*(Number(g.known)/Number(gross))
 }))};
}

export function instrumentValueLabel(value,money){
 if(value===null)return 'Wert offen';
 const n=Number(value);
 return n>0&&n<0.005?'< 0,01 €':money(n);
}

export function instrumentAllocationMarkup(report,{esc,money,limit}){
 const note=report.missing?'Gewichte offen · '+report.missing+' Position(en) ohne vollständige EUR-Bewertung.':'Anteil an allen positiven Anlagen einschließlich Guthaben, nach gespeicherten EUR-Bewertungen.';
 const debt=report.unknownLiabilities?' Verbindlichkeiten teilweise unbewertet.':report.liabilities!=='0'?' Verbindlichkeiten separat: '+money(Number(report.liabilities))+'.':'';
 const rows=report.rows.slice(0,limit).map((r,i)=>{
  const weight=r.percent===null?'Gewicht offen':formatAllocationShare(r.percent);
  return '<details class="analysis-instrument" data-instrument-index="'+i+'"><summary><span class="instrument-summary"><span>'+esc(r.name)+(r.identity?' <small>'+esc(r.identity)+'</small>':'')+'</span><strong>'+esc(instrumentValueLabel(r.value,money))+'</strong><small>'+esc(weight)+' · '+r.members.length+' '+(r.members.length===1?'Position':'Positionen')+'</small>'+
   (r.percent===null?'':'<meter min="0" max="100" value="'+r.percent+'" aria-hidden="true"></meter>')+'</span></summary><ul></ul></details>';
 }).join('');
 return '<p class="small-help">'+esc(note+debt)+'</p>'+(rows||'<p class="small-help">Keine positiven oder unbewerteten Anlagen vorhanden.</p>')+
  (report.rows.length>limit?'<button class="btn outline" type="button" data-more-instruments>Weitere Anlagen anzeigen</button>':'');
}

/** Static graphic and readable text; the enclosing summary remains the only control. */
export function renderAccountAllocation(share,esc){
 if(!Number.isFinite(share?.percent))return '';
 const arc=share.percent===null?'':'<circle cx="20" cy="20" r="16" pathLength="100" fill="none" stroke="currentColor" stroke-width="4" transform="rotate(-90 20 20)" stroke-dasharray="'+share.percent.toFixed(8)+' '+(100-share.percent).toFixed(8)+'"/>';
 return '<span class="account-allocation" role="img" aria-label="'+esc(share.name)+'"><svg viewBox="0 0 40 40" aria-hidden="true" focusable="false"><circle cx="20" cy="20" r="16" fill="none" stroke="currentColor" stroke-width="4" class="account-allocation-track"/>'+arc+'</svg><span aria-hidden="true">'+esc(share.label)+'</span></span>';
}
/** Allocation shares represent positive asset values, never net worth after liabilities. */
/** Accessible name always starts with the visible label and share (WCAG 2.5.3). */
// Visible text order is label, share, total; the name repeats it so it contains the visible text (WCAG 2.5.3).
export function allocationCenterName(label,share,value,incomplete=false,visible=''){return label+', '+share+': '+(visible&&visible!==value?visible+' ('+value+')':value)+' · '+(incomplete?'Bekannte Werte anzeigen':'Gesamtwert des Portfolios anzeigen');}
export function allocationBreakdown(model,valueEUR,types){
 const byKind=new Map(Object.keys(types).map(key=>[key,0]));
 let gross=0,liabilities=0;
 for(const position of model.positions||[]){
  const amount=Number(valueEUR(position));
  if(!Number.isFinite(amount))continue;
  if(amount<0){liabilities+=-amount;continue;}
  if(amount===0)continue;
  const kind=byKind.has(position.kind)?position.kind:'other';
  byKind.set(kind,byKind.get(kind)+amount);
  gross+=amount;
 }
 const slices=[...byKind].filter(([,value])=>value>0).map(([key,value])=>({
  key,name:types[key],value,percent:gross>0?100*value/gross:0
 }));
 return {slices,gross,liabilities};
}
export function renderAllocationDonut(data,{money,esc,colors,netTotal,selectedKey=null,valuation=null}){
 const {slices,liabilities}=data;
 const chosen=slices.find(x=>x.key===selectedKey);
 let offset=0;
 const segments=slices.map((item,index)=>{
  const start=offset;offset+=item.percent;
  const title=esc(item.name+': '+money(item.value)+' ('+formatAllocationShare(item.percent)+')');
  return '<rect class="allocation-segment" data-allocation-index="'+index+'" data-allocation-key="'+esc(item.key)+'" tabindex="0" role="button" aria-label="'+title+'" aria-pressed="'+(chosen?.key===item.key)+'" x="'+start+'" y="0" width="'+item.percent+'" height="10" fill="'+esc(colors[item.key]||'#657387')+'"></rect>';
 }).join('');
 const rows=slices.map((item,index)=>'<button class="alloc-legend-row" type="button" data-allocation-index="'+index+'" data-allocation-key="'+esc(item.key)+'" aria-pressed="'+(chosen?.key===item.key)+'">'+
  '<span class="legend-left"><span class="legend-dot"></span>'+
  '<span class="alloc-legend-copy"><strong>'+esc(item.name)+'</strong><small>'+esc(money(item.value))+'</small></span></span>'+
  '<b>'+esc(formatAllocationShare(item.percent))+'</b></button>').join('');
 const explanatory=liabilities>0?'<p class="allocation-note">Anteile der positiven Anlagen. Verbindlichkeiten: '+esc(money(-liabilities))+' (vom Netto abgezogen).</p>':'';
 const rest= !slices.length?'<div class="allocation-empty">'+(valuation?.missing?'Keine bekannten positiven Werte.':'Keine positiven Anlagen vorhanden.')+'</div>':rows+explanatory;
 const value=chosen?money(chosen.value):(valuation?.value??money(netTotal));
 const label=chosen?chosen.name:'Portfolio';
 const share=chosen?formatAllocationShare(chosen.percent):valuation?.missing?(valuation.allUnknown?'Nicht bewertet':'Teilsumme'):liabilities>0?'Nettovermögen':'Gesamtwert';
 return {donut:'<svg class="allocation-svg" viewBox="0 0 100 10" preserveAspectRatio="none" role="group" aria-label="Anlageklassen. Segmente auswählen, um Werte anzuzeigen.">'+
  '<rect class="allocation-track" width="100" height="10" fill="#e8efe9"/>'+segments+'</svg>'+
  '<button class="donut-inner allocation-center" type="button" aria-label="'+esc(allocationCenterName(label,share,value,Boolean(valuation?.missing),!chosen&&valuation?.allUnknown?'–':compactMoney(chosen?chosen.value:netTotal)))+'" title="'+esc(valuation?.value??money(netTotal))+'">'+
  '<span id="donutLabel">'+esc(label)+'</span> <small id="donutShare">'+esc(share)+'</small> '+
  '<strong id="donutTotal" title="'+esc(value)+'">'+esc(!chosen&&valuation?.allUnknown?'–':compactMoney(chosen?chosen.value:netTotal))+'</strong></button>',
  legend:rest,activeIndex:chosen?slices.indexOf(chosen):-1};
}
export function attachAllocationInteractions(root,{slices,money,netTotal,initialIndex=-1,valuation=null}){
 const donut=root.querySelector('#donut'),legend=root.querySelector('#allocationLegend');
 if(!donut||!legend)return;
 const center=donut.querySelector('.allocation-center');
 const label=donut.querySelector('#donutLabel'),value=donut.querySelector('#donutTotal'),share=donut.querySelector('#donutShare');
 const segments=[...donut.querySelectorAll('[data-allocation-index]')];
 const buttons=[...legend.querySelectorAll('[data-allocation-index]')];
 const controls=[...segments,...buttons];
 let pinned=initialIndex>=0?initialIndex:-1;
 // Keep the pointer's text node stable through focus/blur (WebKit click dispatch).
 const text=(node,next)=>{if(node.textContent!==next)node.textContent=next;};
 function display(index){
  const item=slices[index];
  text(label,item?.name||'Portfolio');
  text(value,!item&&valuation?.allUnknown?'–':compactMoney(item?.value??netTotal));
  value.title=!item&&valuation?.allUnknown?'Nicht bewertet':money(item?.value??netTotal);
  text(share,item?formatAllocationShare(item.percent):valuation?.missing?(valuation.allUnknown?'Nicht bewertet':'Teilsumme'):(root.dataset.hasLiabilities==='true'?'Nettovermögen':'Gesamtwert'));
  controls.forEach(el=>{
   const active=Number(el.dataset.allocationIndex)===index;
   el.classList.toggle('active',active);
   el.setAttribute('aria-pressed',String(Number(el.dataset.allocationIndex)===pinned));
  });
  center.setAttribute('aria-label',allocationCenterName(label.textContent,share.textContent,!item&&valuation?.allUnknown?'Nicht bewertet':money(item?.value??netTotal),Boolean(valuation?.missing),value.textContent));
 }
 function pin(index){
  pinned=pinned===index?-1:index;
  display(pinned);
 }
 for(const control of controls){
  const index=Number(control.dataset.allocationIndex);
  control.addEventListener('pointerenter',()=>display(index));
  control.addEventListener('pointerleave',()=>display(pinned));
  control.addEventListener('focus',()=>display(index));
  control.addEventListener('blur',()=>display(pinned));
  control.addEventListener('click',()=>pin(index));
  control.addEventListener('keydown',e=>{
   if(e.key==='Escape'){e.preventDefault();pinned=-1;display(-1);center.focus();return;}
   if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
    e.preventDefault();
    const set=segments.includes(control)?segments:buttons;
    set[(index+(e.key==='ArrowRight'?1:-1)+set.length)%set.length]?.focus();
   }
   if(segments.includes(control)&&(e.key==='Enter'||e.key===' ')){e.preventDefault();pin(index);}
  });
 }
 center.addEventListener('click',()=>{pinned=-1;display(-1);center.focus({preventScroll:true});});
 display(pinned);
}
