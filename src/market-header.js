import {bindLocalIndex} from './local-market-index.js';
import {closeModal,configureModal,openModal} from './modal.js';
import {bindInfoDialog} from './section-views.js';
import {compareObservations,indicators,displayValue,sameMarketSeries,validMarketFailure,validObservation,marketClimate} from './market-indicators.js';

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
function mergeRow(spec,old,row){
 if(!validObservation(old,spec)||!sameMarketSeries(old,row))return row;
 if(validMarketFailure(spec,row))return {...old,state:'cached',upstreamNote:row.upstreamNote,retryAfter:row.retryAfter};
 if(compareObservations(row,old)<0)return old;
 return row;
}
async function saveRows(rows){
 const db=await openCache();
 try{
  await new Promise((resolve,reject)=>{
   const tx=db.transaction(storeName,'readwrite'),store=tx.objectStore(storeName);
   for(const spec of indicators){
    const row=rows.get(spec.id);
    if(validObservation(row,spec)||validMarketFailure(spec,row)){
     const request=store.get(spec.id);
     request.onsuccess=()=>store.put(mergeRow(spec,request.result,row));
    }else store.delete(spec.id);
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
 return validObservation(row,spec)&&(row.state==='cached'||Date.now()-Date.parse(row.observed)>spec.age*86400000);
}

const hintPreference='foliolab-open-market-details-seen';
const fixedScale=id=>id==='usMood'||id==='fng';
export function createMarketHeader(onSelect=()=>{}){
 const mode=byId('overviewMode'),panel=byId('marketPanel'),grid=byId('marketGrid'),sheet=byId('marketSheet'),status=byId('marketStatus');
 const marketTitle=byId('marketTitle'),hint=byId('marketHint');
 try{hint.hidden=localStorage.getItem(hintPreference)==='1';}catch{}
 const data=new Map(),buttons=new Map();
 function updateFade(){grid.toggleAttribute('data-more-right',grid.scrollWidth-grid.clientWidth-grid.scrollLeft>1);}
 grid.addEventListener('scroll',updateFade,{passive:true});
 new ResizeObserver(updateFade).observe(grid);
 let selected=false,detail=null,activeRequest=null,read=null,nextAttempt=0,requestFailure='';
 function drawSheet(id){
  const spec=indicators.find(s=>s.id===id),row=data.get(id),valid=validObservation(row,spec);
  byId('marketSheetTitle').textContent=spec.name;
  const value=valid?displayValue(row.value,id)+(spec.unit?' '+spec.unit:''):'Kein gespeicherter Wert';
  const content=[node('strong',value,'market-detail-value')];
  if(valid){
   content.push(node('p','Stand '+dateLabel(row.observed,spec.monthly)+(row.classification?' · '+row.classification:'')));
  }
  content.push(node('p',spec.description));
  if(valid&&id==='usMood'){
   const percent=new Intl.NumberFormat('de-DE',{style:'percent',minimumFractionDigits:1,maximumFractionDigits:1});
   content.push(node('div','Abstand zum 125-Tage-Schnitt: '+(row.momentum>0?'+':'')+percent.format(row.momentum)),
    node('div','30-Tage-Volatilität (annualisiert): '+percent.format(row.volatility)));
  }
  if(fixedScale(id)){
   content.push(node('p','Feste Indexgrenzen · Minimum 0 · Maximum 100 · '+spec.period));
  }else if(valid&&row.range){
   const range=row.range;
   content.push(node('p','Historische Bandbreite'));
   if(range.lowDate&&range.highDate&&(!range.short||range.from)){
    content.push(node('p',range.short?'Verfügbare Spanne seit '+dateLabel(range.from,spec.monthly):spec.period+(id==='btc'?' · UTC-Tageswerte':'')));
    for(const [caption,n,d] of [['Tief',range.low,range.lowDate],['Hoch',range.high,range.highDate]]){
     content.push(node('div',caption+'  '+displayValue(n,id)+(spec.unit?' '+spec.unit:'')+' · '+dateLabel(d,spec.monthly)));
    }
   }else{
    if(!range.short)content.push(node('p',spec.period));
    content.push(node('div','Tief '+displayValue(range.low,id)+' · Hoch '+displayValue(range.high,id)));
   }
  }else if(valid)content.push(node('p','Für die Spanne fehlen Vergleichswerte.'));
  if(isOld(row,spec))content.push(node('p','Letzter verfügbarer Datenstand.'));
  if(row?.upstreamNote)content.push(node('p',row.upstreamNote));
  if(requestFailure&&requestFailure!==row?.upstreamNote)content.push(node('p',requestFailure));
  const source=valid&&row.provider==='kraken'?{source:'Kraken · UTC-Tagesschluss',url:'https://www.kraken.com/prices/bitcoin'}:
   valid&&row.provider==='nyfed'?{source:'Federal Reserve Bank of New York',url:'https://www.newyorkfed.org/markets/reference-rates/effr'}:spec;
  content.push(sourceLink(source,source.source+' ↗'));
  byId('marketSheetContent').replaceChildren(...content);
 }
 for(const spec of indicators){
  const b=node('button',null,'market-cell');b.type='button';
  b.setAttribute('aria-haspopup','dialog');b.setAttribute('aria-controls','marketSheet');b.setAttribute('aria-expanded','false');
  b.classList.toggle('market-mood',fixedScale(spec.id));
  const label=node('span',null,'market-label');
  for(const line of spec.label)label.append(node('span',line));
  const value=node('b','–'),top=node('small',''),base=node('small','');
  const rail=node('span',null,'market-rail'),dot=node('i');rail.append(dot);rail.setAttribute('aria-hidden','true');
  b.append(label,value,top,rail,base);grid.append(b);
  buttons.set(spec.id,{b,value,top,base,dot});
  b.addEventListener('click',()=>{
   detail=spec.id;drawSheet(detail);
   if(openModal(sheet,b)){
    b.setAttribute('aria-expanded','true');
    hint.hidden=true;
    try{localStorage.setItem(hintPreference,'1');}catch{}
   }
  });
 }
 configureModal(sheet,{onClose:()=>{
  if(detail)buttons.get(detail).b.setAttribute('aria-expanded','false');
  detail=null;
 }});
 bindInfoDialog(byId('marketInfoToggle'),byId('marketInfo'));
 bindLocalIndex(byId('marketInfo'));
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
   const row=data.get(spec.id),valid=validObservation(row,spec),range=valid?(fixedScale(spec.id)?{low:0,high:100}:row.range):null;
   const {b,value,top,base,dot}=buttons.get(spec.id);
   value.textContent=valid?displayValue(row.value,spec.id,true)+(spec.id==='fed'?'%':''):'–';
   b.classList.toggle('market-old',isOld(row,spec));
   b.setAttribute('aria-label',spec.name+' · '+(valid?displayValue(row.value,spec.id)+' '+(spec.unit||'')+' · '+dateLabel(row.observed,spec.monthly):'Wert fehlt')+' · Details');
   top.textContent=range?displayValue(range.high,spec.id,true):'';
   base.textContent=range?displayValue(range.low,spec.id,true):'';
   if(range)b.setAttribute('aria-description','Tief '+displayValue(range.low,spec.id)+' · Hoch '+displayValue(range.high,spec.id));
   else b.removeAttribute('aria-description');
   dot.hidden=!range||range.high===range.low;
   if(!dot.hidden)dot.style.setProperty('--level',(100*(row.value-range.low)/(range.high-range.low))+'%');
   if(!valid)missing++;
  }
  const dated=indicators.filter(spec=>isOld(data.get(spec.id),spec)).map(spec=>spec.label.join(' '));
  const unavailable=indicators.filter(spec=>!validObservation(data.get(spec.id),spec)).map(spec=>spec.label.join(' '));
  if(!navigator.onLine)status.textContent=missing===indicators.length?'Offline · keine gespeicherten Werte':'Offline · gespeicherte Werte';
  else if(activeRequest&&missing)status.textContent='Marktdaten werden geladen …';
  else if(requestFailure)status.textContent=missing===indicators.length?'Marktdaten derzeit nicht verfügbar.':'Aktualisierung ausstehend · gespeicherte Werte';
  else status.textContent=[unavailable.length?'Wert fehlt: '+unavailable.join(', '):'',dated.length?'Älterer Stand: '+dated.join(', '):''].filter(Boolean).join(' · ');
  if(detail&&sheet.open)drawSheet(detail);
 }
 function restore(stored){
  for(const spec of indicators){
   const row=stored.find(item=>item?.id===spec.id);
   if(validObservation(row,spec)||validMarketFailure(spec,row))data.set(spec.id,row);
  }
 }
 async function load(){
  if(!selected||activeRequest)return;
  const controller=new AbortController();activeRequest=controller;requestFailure='';
  try{
   read??=readRows().then(restore).catch(()=>{});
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
    const rows=new Map();
    for(const spec of indicators){
     const {id}=spec,row=report.rows.find(item=>item?.id===id);
     const accepted=validObservation(row,spec)||validMarketFailure(spec,row)?row:{
      id,state:'unavailable',retryAfter:Date.now()+120000,
      upstreamNote:row?.state==='unavailable'&&row.provider==null&&row.series==null?row.upstreamNote:undefined
     };
     rows.set(id,accepted);
     data.set(id,mergeRow(spec,data.get(id),accepted));
    }
    requestFailure='';await saveRows(rows).catch(()=>{});
   }finally{clearTimeout(timer);}
  }catch{
   if(selected&&activeRequest===controller){requestFailure||=controller.signal.aborted?'/api/market · Zeitüberschreitung':'/api/market · Antwort nicht verfügbar';nextAttempt=Date.now()+60000;for(const row of data.values())if(validObservation(row)&&row.expires<=Date.now())row.state='cached';}
  }finally{
   if(activeRequest===controller){activeRequest=null;if(selected)paint();}
  }
 }
 // Reuse the seven controls and cached observations on first launch.
 // The public refresh still belongs to the explicit Markt action.
 function welcome(){
  const show=!selected&&!byId('onboarding').classList.contains('hidden');
  const host=byId('setupMarket');
  if(show&&grid.parentElement!==host){
   host.append(grid);paint();
   // Avoid creating or upgrading a database merely to show a first-run card.
   if(!read)void Promise.resolve().then(()=>indexedDB.databases?.()).then(async databases=>{
    if(!databases?.some(db=>db.name===cacheName&&db.version===2))return;
    read??=readRows().then(restore).catch(()=>{});
    await read;paint();
   }).catch(()=>{});
  }else if(!show&&grid.parentElement===host)marketTitle.after(grid);
 }
 function select(market){
  selected=market;panel.hidden=!market;welcome();onSelect();
  document.documentElement.classList.toggle('overview-market',market);
  marketTitle.hidden=!market;
  byId('marketInfoToggle').hidden=!market;
  if(!market)closeModal(byId('marketInfo'),{restoreFocus:false});
  for(const button of mode.querySelectorAll('button'))button.setAttribute('aria-pressed',String((button.dataset.overviewMode==='market')===market));
  if(market){
   updateFade();paint();void load();
  }
  else{
   activeRequest?.abort();activeRequest=null;
   closeModal(sheet,{restoreFocus:false});
  }
 }
 mode.addEventListener('click',event=>{
  const button=event.target.closest('[data-overview-mode]');if(button)select(button.dataset.overviewMode==='market');
 });
 window.addEventListener('offline',()=>{if(selected)paint();});
 window.addEventListener('online',()=>{if(selected){nextAttempt=0;void load();}});
 return {welcome,leave(){if(selected)select(false);}};
}
