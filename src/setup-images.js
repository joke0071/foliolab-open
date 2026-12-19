// OCR yields suggestions only. Do not keep the full OCR transcript or file names.
const money=/(\d+(?:[.,]\d+)*)\s*(EUR|USD|CHF|GBP|€)(?!\w)/gi;
const currency=value=>value==='€'?'EUR':value.toUpperCase();
const distinct=values=>[...new Set(values.filter(Boolean))];
// A single separator followed by three digits has two plausible readings.
// Withhold it from numeric fields until the user supplies an explicit value.
export const ambiguousNumber=value=>/^[1-9]\d{0,2}[.,]\d{3}$/.test(value);
const days=text=>distinct(text.split('\n').flatMap(line=>{
 if(!/\b(?:Stand|Stichtag|per|vom|Datum|Bestandsstand)\b/i.test(line))return [];
 return [...line.matchAll(/\b(?:(\d\d?)\.(\d\d?)\.(\d{4})|\d{4}-\d\d-\d\d)\b/g)]
  .map(m=>m[3]?[m[3],m[2].padStart(2,'0'),m[1].padStart(2,'0')].join('-'):m[0]);
}));
export function imageSuggestions({text,confidence}){
 const lines=text.split(/\n/);
 const providers=['Flatex','Ledger','Klarna'].filter(x=>text.toLowerCase().includes(x.toLowerCase()));
 const provider=providers.length===1?providers[0]:'';
 const dates=days(text),date=dates.length===1?dates[0]:'',rows=[],totals=[];
 const accounts=distinct(lines.flatMap(line=>
  line.split(/\b(?:Konto|Depot|Wallet|Depotkonto)[ \t]*:[ \t]*/i).slice(1)
   .map(value=>value.split(/[|;]/,1)[0].trim())));
 const account=accounts.length===1?accounts[0]:'';
 if(!text.trim())return {provider,date,account,depotTotal:'',totals,rows,
  warnings:['Kein Text erkannt. Deutlicheres Bild wählen oder Werte von Hand ergänzen.']};
 const warnings=['Erkennung prüfen, besonders Dezimalstellen, Konten und überlappende Bilder.'];
 if(!provider)warnings.push('Anbieter unklar. Screenshot von Flatex, Ledger oder Klarna wählen oder Positionen von Hand erfassen.');
 if(confidence<85)warnings.push('Text schwer lesbar.');
 if(!date)warnings.push(dates.length?'Mehrere Stichtage. Datum je Zeile zuordnen.':'Stichtag im Bild unklar.');
 if(accounts.length>1)warnings.push('Mehrere Konten. Jede Zeile einem Konto zuordnen.');
 if(provider==='Ledger')warnings.push('Nur sichtbare Token übernehmen. Bei abgeschnittener Liste Screenshot ergänzen.');
 for(const [i,raw] of lines.entries()){
  const line=raw.trim().replace(/(\d)[\u00a0\u202f ](?=\d{3}(?:[.,]\d+)?\s*(?:€|EUR|USD|GBP|CHF|Stück|Stk))/gi,'$1');
  if(!line||/angebot|werbung|eröffnen|bis zu|jetzt|anlegen|aktionen|sichern|bonus|ab \d|prognose|zinsgutschrift/i.test(line))continue;
  const values=[...line.matchAll(money)];
  if(/gesamt|summe|depotwert|saldo|portfolio|total/i.test(line)){
   if(provider==='Flatex'&&values.length===1&&currency(values[0][2])==='EUR')totals.push(values[0][1]);
   continue;
  }
  if(/[-−]\s*\d/.test(line))continue;
  // Quantities on the same OCR line cannot safely be paired with prices,
  // identifiers or networks by their order alone.
  const shares=[...line.matchAll(/(\d+(?:[.,]\d+)*)\s*(?:Stück|Stk\.?|St\.|Anteile)/gi)];
  const tokens=[...line.matchAll(/(\d+(?:[.,]\d+)*)\s+(BTC|ETH|stETH|SOL|LINK|AVAX|S)\b/gi)];
  if(provider==='Flatex'&&(shares.length>1||(line.match(/\bETF\b/gi)||[]).length>1)||
     provider==='Ledger'&&tokens.length>1||
     provider==='Klarna'&&(line.match(/\b(?:festgeld|flexkonto)\b/gi)||[]).length>1){
   warnings.push('Zeile '+(i+1)+' · Mehrere Positionen. Bitte einzeln prüfen und von Hand eingeben.');
   continue;
  }
  const evidence={line:i+1,account,sourceDate:date,
   ...(accounts.length>1?{accountChoices:accounts}:{}),...(dates.length>1?{dateChoices:dates}:{})};
  if(provider==='Klarna'){
   const fixed=/\bfestgeld\b/i.test(line);
   if((!fixed&&!/\bflexkonto\b/i.test(line))||values.length!==1||currency(values[0][2])!=='EUR')continue;
   rows.push({...evidence,type:fixed?'fixed':'flex',quantity:values[0][1],rate:line.match(/(\d+(?:[.,]\d+)?)\s*%/)?.[1]||''});
  }else if(provider==='Flatex'){
   const [qty]=shares;
   if(!qty||!/\bETF\b/i.test(line))continue;
   const code=/\b[A-Z]{2}[A-Z0-9]{9}[0-9]\b/gi;
   const codes=distinct((line.match(code)||[]).map(x=>x.toUpperCase()));
   const isin=codes.length===1?codes[0]:'';
   if(codes.length>1)evidence.isinChoices=codes;
   const name=line.slice(0,qty.index).replace(code,'').replace(/\s+/g,' ').trim();
   if(!name)continue;
   const quote=values.length===2||/kurs/i.test(line)?values[0]:null;
   rows.push({...evidence,type:'etf',name,isin,quantity:qty[1],price:quote?.[1]||'',
    currency:quote?currency(quote[2]):'',reported:values.length===2?values[1][0]:!quote&&values.length===1?values[0][0]:''});
  }else if(provider==='Ledger'){
   const [token]=tokens;
   if(!token)continue;
   const network=line.match(/(?:Netzwerk|Network|Chain)\s*:?\s*([A-Za-z0-9-]+)/i)?.[1]||'';
   rows.push({...evidence,type:'crypto',name:token[2],symbol:token[2],network,quantity:token[1],
    price:'',currency:'',reported:values.at(-1)?.[0]||''});
  }
  if(rows.length>=100){warnings.push('Weitere Zeilen bitte manuell prüfen.');break;}
 }
 const totalsFound=distinct(totals);
 const askTotal=totalsFound.length>1||totalsFound.some(ambiguousNumber);
 const depotTotal=askTotal?'':totalsFound[0]||'';
 for(const row of rows){
  row.rounded=/[≈~…]/.test(lines[row.line-1]);
  if(askTotal)row.totalChoices=totalsFound;
  for(const key of ['quantity','price','rate','reported']){
   const raw=row[key]?.match(/^([\d.,]+)\s*(EUR|USD|CHF|GBP|€)?$/i);
   if(!raw||!ambiguousNumber(raw[1]))continue;
   row.unclear??={};
   row.unclear[key]=raw[1];
   if(key==='reported')row.reportedCurrency=currency(raw[2]);
   row[key]='';
  }
  if(row.unclear||row.isinChoices)warnings.push('Zeile '+row.line+' · '+[
   row.isinChoices?'Mehrere ISIN':'',row.unclear?'Zahlenschreibweise prüfen':''].filter(Boolean).join(' · '));
 }
 if(askTotal)warnings.push('Depotsumme nicht eindeutig. Summe ohne Tausendertrennzeichen eintragen.');
 if(provider&&!rows.length)warnings.push('Keine eindeutige Positionszeile. Bitte die sichtbaren Werte von Hand ergänzen.');
 return {provider,date,account,depotTotal,totals:totalsFound,rows,warnings};
}

export async function rasterImage(file){
 if(!file.size||file.size>12000000)return false;
 const b=new Uint8Array(await file.slice(0,12).arrayBuffer());
 return (file.type==='image/png'&&[137,80,78,71,13,10,26,10].every((x,i)=>b[i]===x))||
  (file.type==='image/jpeg'&&b[0]===255&&b[1]===216&&b[2]===255)||
  (file.type==='image/webp'&&String.fromCharCode(...b.slice(0,4),...b.slice(8))==='RIFFWEBP');
}

export function readScreenshot(bitmap,signal){
 return new Promise((resolve,reject)=>{
  const worker=new Worker(new URL('./ocr/read-image.js',import.meta.url));
  const stop=()=>finish(null);
  function finish(data){
   clearTimeout(timeout);signal.removeEventListener('abort',stop);worker.terminate();
   if(typeof data?.text==='string')resolve(imageSuggestions(data));else reject(Error('Bild nicht lesbar. Bitte Werte von Hand ergänzen.'));
  }
  const timeout=setTimeout(stop,30000);
  signal.addEventListener('abort',stop,{once:true});
  worker.onerror=event=>{event.preventDefault();stop();};
  worker.onmessage=event=>finish(event.data);
  if(signal.aborted)stop();else try{worker.postMessage(bitmap,[bitmap]);}catch{stop();}
 });
}
