// OCR yields suggestions only. Do not keep the full OCR transcript or file names.
const money=/(\d+(?:[.,]\d+)*)\s*(EUR|USD|CHF|GBP|€)(?!\w)/gi;
const currency=value=>value==='€'?'EUR':value.toUpperCase();
const day=text=>{
 const m=text.match(/(?:Stand|Stichtag|per|vom|Datum)\s*:?\s*(\d\d?)\.(\d\d?)\.(\d{4})/i);
 return m?[m[3],m[2].padStart(2,'0'),m[1].padStart(2,'0')].join('-'):'';
};
export function imageSuggestions({text,confidence}){
 const lines=text.split(/\n/);
 const providers=['Flatex','Ledger','Klarna'].filter(x=>text.toLowerCase().includes(x.toLowerCase()));
 const provider=providers.length===1?providers[0]:'';
 const date=day(text),rows=[];
 let depotTotal='';
 const warnings=['Erkennung prüfen, besonders Dezimalstellen, Konten und überlappende Bilder.'];
 if(!provider)warnings.push('Anbieter unklar. Positionen von Hand erfassen.');
 if(confidence<85)warnings.push('Text schwer lesbar.');
 if(!date)warnings.push('Stichtag im Bild unklar.');
 if(provider==='Ledger')warnings.push('Nur sichtbare Token übernehmen. Bei abgeschnittener Liste Screenshot ergänzen.');
 const account=text.match(/^(?:Konto|Depot|Wallet)\s*:\s*([^\n]{1,70})$/im)?.[1]?.trim();
 for(const [i,raw] of lines.entries()){
  const line=raw.trim().replace(/(\d)[\u00a0\u202f ](?=\d{3}(?:[.,]\d+)?\s*(?:€|EUR|USD|GBP|CHF|Stück|Stk))/gi,'$1');
  if(!line||/angebot|werbung|eröffnen|bis zu|jetzt|anlegen|aktionen|sichern|bonus|ab \d|prognose|zinsgutschrift/i.test(line))continue;
  const values=[...line.matchAll(money)];
  if(/gesamt|summe|depotwert|saldo|portfolio|total/i.test(line)){
   if(provider==='Flatex'&&values.length===1&&currency(values[0][2])==='EUR')depotTotal=values[0][1];
   continue;
  }
  if(/[-−]\s*\d/.test(line))continue;
  const evidence={line:i+1,account};
  if(provider==='Klarna'){
   const fixed=/\bfestgeld\b/i.test(line);
   if((!fixed&&!/\bflexkonto\b/i.test(line))||values.length!==1||currency(values[0][2])!=='EUR')continue;
   rows.push({...evidence,type:fixed?'fixed':'flex',quantity:values[0][1],rate:line.match(/(\d+(?:[.,]\d+)?)\s*%/)?.[1]||''});
  }else if(provider==='Flatex'){
   const qty=line.match(/(\d+(?:[.,]\d+)*)\s*(?:Stück|Stk\.?|St\.|Anteile)/i);
   if(!qty||!/\bETF\b/i.test(line))continue;
   const isin=line.match(/\b[A-Z]{2}[A-Z0-9]{9}[0-9]\b/)?.[0]||'';
   const name=line.slice(0,qty.index).replace(isin,'').trim();
   if(!name)continue;
   const quote=values.length===2||/kurs/i.test(line)?values[0]:null;
   rows.push({...evidence,type:'etf',name,isin,quantity:qty[1],price:quote?.[1]||'',
    currency:quote?currency(quote[2]):'',reported:values.length===2?values[1][0]:!quote&&values.length===1?values[0][0]:''});
  }else if(provider==='Ledger'){
   const token=line.match(/(\d+(?:[.,]\d+)*)\s+(BTC|ETH|stETH|SOL|LINK|AVAX|S)\b/i);
   if(!token)continue;
   const network=line.match(/(?:Netzwerk|Network|Chain)\s*:?\s*([A-Za-z0-9-]+)/i)?.[1]||'';
   rows.push({...evidence,type:'crypto',name:token[2],symbol:token[2],network,quantity:token[1],
    price:'',currency:'',reported:values.at(-1)?.[0]||''});
  }
  if(rows.length>=100){warnings.push('Weitere Zeilen bitte manuell prüfen.');break;}
 }
 for(const row of rows)row.rounded=/[≈~…]/.test(lines[row.line-1])||
  /^\d{1,3}[.,]\d{3}$/.test(row.quantity);
 if(provider&&!rows.length)warnings.push('Keine eindeutige Positionszeile. Bitte die sichtbaren Werte von Hand ergänzen.');
 return {provider,date,depotTotal,rows,warnings};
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
   if(data?.text)resolve(imageSuggestions(data));else reject(Error('Bild nicht lesbar. Bitte Werte von Hand ergänzen.'));
  }
  const timeout=setTimeout(stop,30000);
  signal.addEventListener('abort',stop,{once:true});
  worker.onerror=event=>{event.preventDefault();stop();};
  worker.onmessage=event=>finish(event.data);
  if(signal.aborted)stop();else try{worker.postMessage(bitmap,[bitmap]);}catch{stop();}
 });
}
