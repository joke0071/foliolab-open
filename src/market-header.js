import {indicators,displayValue,validObservation,marketClimate} from './market-indicators.js';

const cacheName='foliolab-market',storeName='indicators';
function openCache(){
 return new Promise((resolve,reject)=>{
  const req=indexedDB.open(cacheName,2);
  req.onupgradeneeded=()=>{
   if(req.result.objectStoreNames.contains(storeName))req.transaction.objectStore(storeName).delete('vix');
   else req.result.createObjectStore(storeName,{keyPath:'id'});
  };
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error);
 });
}
async function readRows(){
 const db=await openCache();
 try{
  return await new Promise((resolve,reject)=>{
   const req=db.transaction(storeName).objectStore(storeName).getAll();
   req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
  });
 }finally{db.close();}
}
function mergeRow(old,row){
 if(!validObservation(old))return row;
 if(!validObservation(row))return {...old,state:'cached',upstreamNote:row.upstreamNote,retryAfter:row.retryAfter};
 if(row.observed<old.observed||(row.observed===old.observed&&row.fetched<old.fetched))return old;
 return row;
}
async function saveRows(rows){
 const db=await openCache();
 try{
  await new Promise((resolve,reject)=>{
   const tx=db.transaction(storeName,'readwrite'),store=tx.objectStore(storeName);
   for(const row of rows){
    const request=store.get(row.id);
    request.onsuccess=()=>store.put(mergeRow(request.result,row));
   }
   tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(tx.error);
  });
 }finally{db.close();}
}
const byId=id=>document.getElementById(id);
const node=(tag,text,className)=>{
 const el=document.createElement(tag);if(text!=null)el.textContent=text;if(className)el.className=className;return el;
};
function sourceLink(spec,label){
 const link=node('a',label);link.href=spec.url;link.target='_blank';link.rel='noopener noreferrer';return link;
}
function dateLabel(raw,monthly=false){
 return new Intl.DateTimeFormat('de-AT',monthly?{month:'2-digit',year:'numeric',timeZone:'UTC'}:{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'UTC'}).format(new Date(raw));
}
function isOld(row,spec){
 return validObservation(row)&&(row.state==='cached'||Date.now()-Date.parse(row.observed)>spec.age*86400000);
}

export function createMarketHeader(){
 const mode=byId('overviewMode'),panel=byId('marketPanel'),grid=byId('marketGrid'),sheet=byId('marketSheet'),status=byId('marketStatus');
 const wordmark=document.querySelector('.overview-wordmark'),depotTitle=wordmark.parentElement,marketTitle=byId('marketTitle');
 const data=new Map(),buttons=new Map();
 function updateFade(){grid.toggleAttribute('data-more-right',grid.scrollWidth-grid.clientWidth-grid.scrollLeft>1);}
 grid.addEventListener('scroll',updateFade,{passive:true});
 new ResizeObserver(updateFade).observe(grid);
 let selected=false,detail=null,activeRequest=null,read=null,nextAttempt=0,requestFailure='';
 function drawSheet(id){
  const spec=indicators.find(s=>s.id===id),row=data.get(id),valid=validObservation(row);
  const title=node('h2',spec.name);title.id='marketSheetTitle';
  const value=valid?displayValue(row.value,id)+(spec.unit?' '+spec.unit:''):'Kein gespeicherter Wert';
  const content=[title,node('strong',value,'market-detail-value')];
  if(valid){
   content.push(node('p','Stand '+dateLabel(row.observed,spec.monthly)+(row.classification?' · '+row.classification:'')));
  }
  content.push(node('p',spec.description));
  if(valid&&id==='usMood'){
   const percent=new Intl.NumberFormat('de-DE',{style:'percent',minimumFractionDigits:1,maximumFractionDigits:1});
   content.push(node('div','Abstand zum 125-Tage-Schnitt: '+(row.momentum>0?'+':'')+percent.format(row.momentum)),
    node('div','30-Tage-Volatilität (annualisiert): '+percent.format(row.volatility)));
  }
  if(row?.range){
   const range=row.range;
   if(range.lowDate&&range.highDate){
    content.push(node('p',range.short?'Verfügbare Spanne seit '+dateLabel(range.from,spec.monthly):spec.period+(id==='btc'?' · UTC-Tageswerte':'')));
    for(const [caption,n,d] of [['Tief',range.low,range.lowDate],['Hoch',range.high,range.highDate]]){
     content.push(node('div',caption+'  '+displayValue(n,id)+(spec.unit?' '+spec.unit:'')+' · '+dateLabel(d,spec.monthly)));
    }
   }else content.push(node('p',spec.period));
  }else if(valid)content.push(node('p','Für die Spanne fehlen Vergleichswerte.'));
  if(isOld(row,spec))content.push(node('p','Letzter verfügbarer Datenstand.'));
  if(row?.upstreamNote||requestFailure)content.push(node('p',row?.upstreamNote||requestFailure));
  const source=row?.provider==='kraken'?{source:'Kraken · UTC-Tagesschluss',url:'https://www.kraken.com/prices/bitcoin'}:
   row?.provider==='nyfed'?{source:'Federal Reserve Bank of New York',url:'https://www.newyorkfed.org/markets/reference-rates/effr'}:spec;
  content.push(sourceLink(source,source.source+' ↗'));
  byId('marketSheetContent').replaceChildren(...content);
 }
 for(const spec of indicators){
  const b=node('button',null,'market-cell');b.type='button';
  b.setAttribute('aria-haspopup','dialog');b.setAttribute('aria-controls','marketSheet');b.setAttribute('aria-expanded','false');
  const label=node('span',null,'market-label');
  for(const line of spec.label)label.append(node('span',line));
  const value=node('b','–'),top=node('small',''),base=node('small','');
  const rail=node('span',null,'market-rail'),dot=node('i');rail.append(dot);rail.setAttribute('aria-hidden','true');
  b.append(label,value,top,rail,base);grid.append(b);
  buttons.set(spec.id,{b,value,top,base,dot});
  b.addEventListener('click',()=>{
   if(sheet.matches(':popover-open')&&detail===spec.id){sheet.hidePopover();return;}
   if(detail)buttons.get(detail).b.setAttribute('aria-expanded','false');
   detail=spec.id;drawSheet(detail);b.setAttribute('aria-expanded','true');
   if(!sheet.matches(':popover-open'))sheet.showPopover({source:b});
   byId('marketSheetClose').focus({preventScroll:true});
  });
 }

 byId('marketSheetClose').addEventListener('click',()=>{const trigger=buttons.get(detail)?.b;sheet.hidePopover();trigger?.focus({preventScroll:true});});
 document.addEventListener('pointerdown',event=>{
  if(sheet.matches(':popover-open')&&!sheet.contains(event.target)&&!event.target.closest('.market-cell'))sheet.hidePopover();
 });
 document.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&sheet.matches(':popover-open')){
   const trigger=buttons.get(detail)?.b;sheet.hidePopover();trigger?.focus({preventScroll:true});
  }
 });
 sheet.addEventListener('toggle',()=>{
  if(!sheet.matches(':popover-open')&&detail){buttons.get(detail).b.setAttribute('aria-expanded','false');detail=null;}
 });
 const climateNumber=new Intl.NumberFormat('de-AT',{maximumFractionDigits:1});
 function paintClimate(){
  const climate=marketClimate(data),trigger=byId('marketInfoToggle');
  trigger.dataset.climate=byId('marketInfo').dataset.climate=climate.level;
  trigger.setAttribute('aria-label','Marktklima: '+climate.label);
  byId('marketClimateLabel').textContent=climate.label;
  byId('marketClimateReason').textContent=climate.reason;
  for(const [id,value,unit] of [['climateSentiment',climate.sentiment,''],['climateValuation',climate.valuationPct,' %'],['climateMacro',climate.macroPct,' %']]){
   byId(id).textContent=value==null?'–':climateNumber.format(value)+unit;
  }
 }
 function paint(){
  paintClimate();
  let missing=0;
  for(const spec of indicators){
   const row=data.get(spec.id),valid=validObservation(row),range=valid?row.range:null;
   const {b,value,top,base,dot}=buttons.get(spec.id);
   value.textContent=valid?displayValue(row.value,spec.id,true)+(spec.id==='fed'?'%':''):'–';
   b.classList.toggle('market-old',isOld(row,spec));
   b.setAttribute('aria-label',spec.name+' · '+(valid?displayValue(row.value,spec.id)+' '+(spec.unit||'')+' · '+dateLabel(row.observed,spec.monthly):value.textContent)+' · Details');
   top.textContent=range?displayValue(range.high,spec.id,true):'';
   base.textContent=range?displayValue(range.low,spec.id,true):'';
   dot.hidden=!range||range.high===range.low;
   if(!dot.hidden)dot.style.bottom=(100*(row.value-range.low)/(range.high-range.low))+'%';
   if(!valid)missing++;
  }
  const dated=indicators.filter(spec=>isOld(data.get(spec.id),spec)).map(spec=>spec.label.join(' '));
  const unavailable=indicators.filter(spec=>!validObservation(data.get(spec.id))).map(spec=>spec.label.join(' '));
  if(!navigator.onLine)status.textContent=missing===indicators.length?'Offline · keine gespeicherten Werte':'Offline · gespeicherte Werte';
  else if(activeRequest&&missing)status.textContent='Marktdaten werden geladen …';
  else if(requestFailure)status.textContent=missing===indicators.length?'Marktdaten derzeit nicht verfügbar.':'Aktualisierung ausstehend · gespeicherte Werte';
  else status.textContent=[unavailable.length?'Wert fehlt: '+unavailable.join(', '):'',dated.length?'Älterer Stand: '+dated.join(', '):''].filter(Boolean).join(' · ');
  if(detail&&sheet.matches(':popover-open'))drawSheet(detail);
 }
 function accept(stored){
  for(const row of stored){
   if(!row||!buttons.has(row.id))continue;
   const valid=validObservation(row);
   if(!valid&&row.state!=='unavailable')continue;
   data.set(row.id,mergeRow(data.get(row.id),row));
  }
 }
 async function load(){
  if(!selected||activeRequest)return;
  const controller=new AbortController();activeRequest=controller;requestFailure='';
  try{
   read??=readRows().then(accept).catch(()=>{});
   await read;if(controller.signal.aborted)return;
   paint();
   const now=Date.now();
   if(!navigator.onLine||now<nextAttempt||indicators.every(({id})=>{
    const row=data.get(id);return row&&(row.retryAfter>now||row.expires>now);
   }))return;
   const timer=setTimeout(()=>controller.abort(),27000);
   try{
    const response=await fetch('/api/market',{credentials:'same-origin',referrerPolicy:'no-referrer',cache:'no-store',signal:controller.signal});
    if(!response.ok){requestFailure='/api/market · HTTP '+response.status;throw Error('Market response');}
    if(!response.headers.get('content-type')?.includes('application/json')){requestFailure='/api/market · JSON-Antwort fehlt. Anmeldung prüfen.';throw Error('Market format');}
    const report=await response.json();if(report.version!==1||!Array.isArray(report.rows))throw Error('Market format');
    if(controller.signal.aborted)return;
    const rows=indicators.map(({id})=>{
     const row=report.rows.find(item=>item?.id===id);
     if(validObservation(row)||row?.state==='unavailable')return row;
     return {id,state:'unavailable',retryAfter:Date.now()+120000};
    });
    requestFailure='';accept(rows);await saveRows(rows).catch(()=>{});
   }finally{clearTimeout(timer);}
  }catch{
   if(selected&&activeRequest===controller){requestFailure||=controller.signal.aborted?'/api/market · Zeitüberschreitung':'/api/market · Antwort nicht verfügbar';nextAttempt=Date.now()+60000;for(const row of data.values())if(validObservation(row)&&row.expires<=Date.now())row.state='cached';}
  }finally{
   if(activeRequest===controller){activeRequest=null;if(selected)paint();}
  }
 }
 function select(market){
  selected=market;panel.hidden=!market;
  document.documentElement.classList.toggle('overview-market',market);
  marketTitle.hidden=!market;
  (market?marketTitle:depotTitle).prepend(wordmark);
  byId('marketInfoToggle').hidden=!market;
  if(!market&&byId('marketInfo').matches(':popover-open'))byId('marketInfo').hidePopover();
  for(const button of mode.querySelectorAll('button'))button.setAttribute('aria-pressed',String((button.dataset.overviewMode==='market')===market));
  if(market){
   updateFade();paint();void load();
  }
  else{
   activeRequest?.abort();activeRequest=null;
   if(sheet.matches(':popover-open'))sheet.hidePopover();
  }
 }
 mode.addEventListener('click',event=>{
  const button=event.target.closest('[data-overview-mode]');if(button)select(button.dataset.overviewMode==='market');
 });
 window.addEventListener('offline',()=>{if(selected)paint();});
 window.addEventListener('online',()=>{if(selected){nextAttempt=0;void load();}});
 return {leave(){if(selected)select(false);}};
}
