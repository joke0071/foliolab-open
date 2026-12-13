import {parseUnambiguousJSON} from './strict-json.js';

const lifetime=48*3600000;
function utc(value){
 if(typeof value!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value))return NaN;
 const ms=Date.parse(value);
 return Number.isFinite(ms)&&new Date(ms).toISOString()===(value.includes('.')?value:value.slice(0,-1)+'.000Z')?ms:NaN;
}

// Keep this comparison outside the market observation and cache pipelines.
export function localIndex(text,now,previous){
 const {data,status}=parseUnambiguousJSON(text,()=>new Error())??{};
 const index=utc(data?.update_time),response=utc(status?.timestamp),value=data?.value;
 if(!['0',0].includes(status?.error_code)||!Number.isInteger(value)||value<0||value>100||
    typeof data.value_classification!=='string'||!data.value_classification.trim()||
    ![index,response,now].every(Number.isFinite)||index>response||response>now+60000||now-index>=lifetime)
  throw new Error('Ungültiger oder veralteter Indexstand');
 if(previous&&(previous.index>index||previous.response>response||
    (previous.index===index&&previous.value!==value)))
  throw new Error('Älterer oder widersprüchlicher Indexstand');
 return {index,response,value,loaded:now};
}

// A user-authored comparison record, never a CNN API response or proof of provenance.
export function localEquityIndex(text,now,previous){
 const item=parseUnambiguousJSON(text,()=>new Error());
 const index=utc(item?.observedAt),value=item?.value;
 if(item?.source!=='CNN'||item.indicator!=='Fear & Greed Index'||Object.keys(item).length!==4||
    !Number.isFinite(value)||value<0||value>100||![index,now].every(Number.isFinite)||
    index>now||now-index>=lifetime)
  throw new Error('Ungültiger oder veralteter Aktienindex');
 if(previous&&(previous.index>index||(previous.index===index&&previous.value!==value)))
  throw new Error('Älterer oder widersprüchlicher Aktienindex');
 return {index,value,loaded:now};
}

export function bindLocalIndex(dialog){
 bindComparison(dialog,'#localIndex','CoinMarketCap',localIndex);
 bindComparison(dialog,'#localEquityIndex','CNN · eigene Angabe',localEquityIndex);
}

function bindComparison(dialog,selector,label,parse){
 const section=dialog.querySelector(selector);
 if(!section)return;
 const consent=section.querySelector('[type=checkbox]'),file=section.querySelector('[type=file]');
 const button=section.querySelector('button'),output=section.querySelector('[role=status]');
 let revision=0,previous,timer;
 function clear(){
  revision++;
  clearTimeout(timer);
  output.replaceChildren();
  file.value='';
 }
 function reset(){
  clear();
  previous=null;
  consent.checked=false;
  button.disabled=true;
 }
 function close(){reset();section.open=false;}
 close();
 dialog.addEventListener('close',close);
 window.addEventListener('pagehide',close);
 section.addEventListener('toggle',()=>{if(!section.open)reset();});
 consent.addEventListener('change',()=>{if(consent.checked)button.disabled=false;else reset();});
 button.addEventListener('click',()=>file.click());
 file.addEventListener('change',async()=>{
  const selected=file.files[0];
  clear();
  if(!consent.checked||!selected)return;
  const current=revision;
  if(selected.size>16384){output.textContent='Datei größer als 16 KiB.';return;}
  try{
   const bytes=await selected.arrayBuffer();
   if(current!==revision||!dialog.open||!section.open||!consent.checked)return;
   const row=parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes),Date.now(),previous);
   previous=row;
   const title=document.createElement('strong');
   title.textContent=label+' · '+row.value+' / 100';
   output.append(title);
   for(const [name,ms] of [['Indexstand',row.index],['API-Antwort',row.response],['Lokal eingelesen',row.loaded]]){
    if(ms===undefined)continue;
    const line=document.createElement('p'),time=document.createElement('time');
    time.dateTime=new Date(ms).toISOString();
    time.textContent=time.dateTime.replace('T',' ').replace('Z',' UTC');
    line.append(name+' ',time);
    output.append(line);
   }
   timer=setTimeout(()=>{clear();output.textContent='Indexstand abgelaufen.';},row.index+lifetime-Date.now());
  }catch{
   if(current===revision)output.textContent='Datei ungültig, veraltet oder widersprüchlich. Bitte Quelle und Zeitangaben prüfen.';
  }
 });
}
