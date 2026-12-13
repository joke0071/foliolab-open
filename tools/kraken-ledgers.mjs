// Local CLI only. No server, proxy, browser credential store or configurable host.
import {createHash,createHmac} from 'node:crypto';
import {request} from 'node:https';
import {createInterface} from 'node:readline/promises';
import {Writable} from 'node:stream';
import {setTimeout as wait} from 'node:timers/promises';
import {link,unlink,mkdtemp,readFile,writeFile,realpath,stat} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseUnambiguousJSON} from '../src/strict-json.js';
import {parseKrakenLedgerResponse,KRAKEN_LEDGER_API_MAX_BYTES as limit} from '../src/kraken-ledger-api.js';
import {parseKrakenLedgerCSV,KRAKEN_LEDGER_HEADERS as columns} from '../src/kraken-ledger.js';
import {prepareKrakenSourcePlan} from '../src/kraken-source-plan.js';

const path='/0/private/Ledgers';
class LocalError extends Error{}
function requireFact(ok,reason){if(!ok)throw new LocalError(reason);}
function parse(text){
 try{return parseUnambiguousJSON(text,()=>Error());}
 catch{throw new LocalError('JSON unlesbar oder mehrdeutig.');}
}
function privatePost(headers,body){
 return new Promise((resolve,reject)=>{
  const req=request({hostname:'api.kraken.com',port:443,path,method:'POST',agent:false,rejectUnauthorized:true,
   signal:AbortSignal.timeout(30000),headers},async res=>{
   if(res.statusCode!==200){res.destroy();reject(new LocalError(res.statusCode===429?'Abruflimit erreicht.':'HTTP-Abruf abgelehnt.'));return;}
   try{
    const chunks=[];let length=0;
    for await(const part of res){
     length+=part.length;
     requireFact(length<=limit,'Antwortseite zu groß.');
     chunks.push(part);
    }
    resolve(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
   }catch{reject(new LocalError('Antwort unvollständig.'));}
  });
  req.on('error',()=>reject(new LocalError('Verbindung fehlgeschlagen.')));
  req.end(body);
 });
}
const digest=s=>createHash('sha256').update(s).digest('hex');
const fingerprint=row=>digest(JSON.stringify(row.values));
function reviewed(text){
 const doc=parseKrakenLedgerResponse(text);
 requireFact(doc.pagination.status==='chain-end','Nur eine abgeschlossene Cursor-Kette ist zulässig.');
 const rows=new Map();
 for(const row of doc.rows){
  const id=row.values.txid,old=rows.get(id);
  requireFact(!old||fingerprint(old)===fingerprint(row),'Widersprüchliche Ledger-ID auf Seite '+row.page+'.');
  rows.set(id,row);
 }
 return [...rows.values()];
}

export async function captureLedgers(key,secret,{post=privatePost,delay=wait,now=Date.now}={}){
 requireFact(/^[A-Za-z0-9+/=]{8,256}$/.test(key)&&secret.length>=8&&secret.length<=256&&
  Buffer.from(secret,'base64').toString('base64')===secret,'Schlüsselformat prüfen.');
 const end=Math.floor(now()/1000)-1,pages=[],seen=new Set();
 let cursor=null,last=0,bytes=0;
 do{
  requireFact(pages.length<100,'Mehr als 100 Seiten. Kein Teilimport, CSV verwenden.');
  if(pages.length)await delay(5000);
  const nonce=String(last=Math.max(now(),last+1));
  const body=new URLSearchParams({nonce,with_cursor:'true',end:String(end),...(cursor?{cursor}:{})}).toString();
  const signature=createHmac('sha512',Buffer.from(secret,'base64')).update(path)
   .update(createHash('sha256').update(nonce+body).digest()).digest('base64');
  const response=parse(await post({'Content-Type':'application/x-www-form-urlencoded','API-Key':key,'API-Sign':signature},body));
  requireFact(Array.isArray(response?.error)&&!response.error.length,'Kraken lehnt Seite '+(pages.length+1)+' ab. Leserecht, Nonce und Abruflimit prüfen.');
  requireFact(response.result?.count===null,'Cursor-Modus fehlt.');
  const next=response.result.cursor?.next??null;
  requireFact(next===null||typeof next==='string'&&next.length>0&&next.length<=4096&&!seen.has(next),'Ungültiger oder wiederholter Cursor.');
  if(next!==null)seen.add(next);
  // Check raw schema before replacing opaque tokens with local link digests.
  const page=parseKrakenLedgerResponse(JSON.stringify(response));
  requireFact(page.rows.every(r=>Number(r.values.time)<=end),'Eintrag nach dem festen Abrufende.');
  if(next!==null)response.result.cursor.next=digest(next);
  const item={cursor:cursor===null?null:digest(cursor),response};
  const encoded=JSON.stringify(item);
  requireFact(![key,secret,signature].some(s=>encoded.includes(s)),'Antwort enthält vertrauliche Felder.');
  bytes+=Buffer.byteLength(encoded)+1;
  requireFact(bytes+1<=limit,'Mehr als 2 MB. Kein Teilimport, CSV verwenden.');
  pages.push(item);cursor=next;
 }while(cursor!==null);
 const text=JSON.stringify(pages);
 const areas=reviewed(text).map(row=>({id:row.values.txid,proof:fingerprint(row),wallet:'',subclass:''}));
 return {text,areas,end};
}

// Exact base codes also recognized by the Trades adapter. Never strip Earn suffixes.
const codes=new Map([['ZEUR','EUR'],['ZUSD','USD'],['XXBT','BTC'],['XBT','BTC'],['XETH','ETH']]);
const canonical=asset=>codes.get(asset)??asset;
const quote=s=>'"'+s.replaceAll('"','""')+'"';
export function prepareLedgerFile(text,areas,original=''){
 const rows=reviewed(text);
 requireFact(rows.length&&Array.isArray(areas)&&areas.length===rows.length,'Keine Einträge oder unvollständige Bereichsliste.');
 const byId=new Map(areas.map(a=>[a.id,a])),native=new Map();
 if(original)for(const row of parseKrakenLedgerCSV(original).rows){
  const id=row.values.txid;
  const previous=native.get(id);
  requireFact(id&&(!previous||columns.every(k=>row.values[k]===previous.values[k]))&&!row.transferHash,'CSV-ID nicht eindeutig oder zusätzlicher Transferbeleg. Original separat prüfen.');
  native.set(id,row);
 }
 const lines=[columns.join(',')],times=new Map();
 const refs=new Set(rows.map(r=>r.values.refid));
 for(const [id,row] of native)requireFact(byId.has(id)||!refs.has(row.values.refid),
  'Die CSV enthält zusätzliche Beine einer abgerufenen Referenzgruppe.');
 for(const row of rows){
  const v=row.values,a=byId.get(v.txid),other=native.get(v.txid);
  const conflict='Zuordnung oder CSV widerspricht dem Ledger auf Seite '+row.page+', Beleg '+row.line+'.';
  requireFact(a?.proof===fingerprint(row)&&Object.keys(a).sort().join(',')==='id,proof,subclass,wallet',conflict);
  const time=row.timestampUTC.replace('T',' ').replace('Z','');
  requireFact(v.aclass==='currency'&&row.feeAsset&&v.refid&&['amount','fee','balance'].every(k=>row.numbers[k]!==null),conflict);
  let values;
  if(other){
   const c=other.values;
   requireFact(c.time===time&&['refid','type','subtype','aclass'].every(k=>c[k]===v[k])&&
    canonical(v.asset)===c.asset&&c.feecurrency===c.asset&&
    ['amount','fee','balance'].every(k=>other.numbers[k]===row.numbers[k])&&
    (!a.wallet||a.wallet===c.wallet)&&(!a.subclass||a.subclass===c.subclass),conflict);
   values=c; // Keep all CSV fields byte-for-field for existing source fingerprints.
  }else{
   requireFact(['spot / main','earn / liquid'].includes(a.wallet)&&['crypto','fiat','stable_coin'].includes(a.subclass),
    'Beleg '+row.line+': Wallet und Unterklasse ausdrücklich zuordnen oder passende CSV beilegen.');
   const asset=canonical(v.asset);
   values={...v,time,asset,feecurrency:asset,wallet:a.wallet,subclass:a.subclass,amountusd:'',feeusd:'',balanceusd:''};
  }
  // Native CSV has second resolution. Do not collapse distinct source times in
  // a single operation or in the same wallet stream to an apparent tie.
  for(const key of [JSON.stringify([time,v.refid]),JSON.stringify([time,values.asset,values.wallet])]){
   requireFact(!times.has(key)||times.get(key)===v.time,'Untersekunden-Reihenfolge im CSV nicht eindeutig abbildbar.');
   times.set(key,v.time);
  }
  requireFact(values.wallet&&values.subclass&&columns.every(k=>typeof values[k]==='string'&&!/^[\s=+@-]/.test(values[k])||
   ['amount','fee','balance','amountusd','feeusd','balanceusd'].includes(k)&&/^[+-]?\d+(\.\d+)?$/.test(values[k])),conflict);
  lines.push(columns.map(k=>quote(values[k])).join(','));
 }
 const csv=lines.join('\n');
 const doc=parseKrakenLedgerCSV(csv);
 requireFact(doc.rows.length===rows.length&&doc.rows.every((r,i)=>r.values.txid===rows[i].values.txid),'Ledger-Zeilen nicht verlustfrei lesbar.');
 prepareKrakenSourcePlan([doc]);
 return csv;
}

async function save(dir,name,data){
 const tmp=join(dir,'.'+name+'.partial');
 await writeFile(tmp,data,{flag:'wx',mode:0o600,flush:true});
 try{await link(tmp,join(dir,name));}finally{await unlink(tmp);}
}
async function load(file,max=limit){
 requireFact((await stat(file)).size<=max,'Datei zu groß.');
 return new TextDecoder('utf-8',{fatal:true}).decode(await readFile(file));
}
async function run([command,folder,csv,...rest]){
 const root=await realpath(fileURLToPath(new URL('..',import.meta.url))),home=await realpath(homedir());
 requireFact(home!==root&&!home.startsWith(root+sep),'Privates Benutzerverzeichnis außerhalb des Projekts nötig.');
 if(command==='capture'&&!folder){
  requireFact(process.stdin.isTTY&&process.stderr.isTTY&&!process.env.NODE_DEBUG&&!process.env.NODE_DEBUG_NATIVE&&!process.env.NODE_OPTIONS&&
   !process.env.NODE_USE_ENV_PROXY&&!process.env.SSLKEYLOGFILE&&!process.env.NODE_TLS_REJECT_UNAUTHORIZED&&!process.execArgv.length,
   'Nur lokal im Terminal ohne Debugging oder Proxy starten.');
  const prompt=createInterface({input:process.stdin,output:new Writable({write(_chunk,_encoding,done){done();}}),terminal:true,historySize:0});
  const ask=message=>{process.stderr.write(message);return prompt.question('');};
  let key,secret;
  try{
   requireFact(await ask('Nur Ledger-Leserecht, dedizierter Schlüssel ohne Handel und Auszahlung, keine parallele Nutzung. Mit JA bestätigen: ')==='JA','Abgebrochen.');
   key=await ask('\nAPI-Key (verdeckt): ');
   secret=await ask('\nAPI-Secret (verdeckt): ');
  }finally{prompt.close();process.stderr.write('\n');}
  const result=await captureLedgers(key,secret);
  const dir=await mkdtemp(join(home,'foliolab-ledgers-'));
  await save(dir,'ledgers.json',result.text);
  await save(dir,'areas.json',JSON.stringify({capture:digest(result.text),areas:result.areas},null,2));
  console.log('Lokaler Ordner im Benutzerverzeichnis:',dir.slice(home.length+1),'· bis',new Date(result.end*1000).toISOString(),'·',result.areas.length,'Ledger-IDs.');
  return;
 }
 requireFact(command==='prepare'&&/^foliolab-ledgers-[A-Za-z0-9]{6}$/.test(folder??'')&&!rest.length,
  'Aufruf: node tools/kraken-ledgers.mjs capture oder prepare ORDNER [Ledger.csv]');
 const dir=join(home,folder);
 requireFact(await realpath(dir)===dir&&((await stat(dir)).mode&0o077)===0,'Privates Abrufverzeichnis erforderlich.');
 const text=await load(join(dir,'ledgers.json')),bindings=parse(await load(join(dir,'areas.json'),4000000));
 requireFact(bindings.capture===digest(text),'Abruf verändert. Keine Teilübernahme.');
 const output=prepareLedgerFile(text,bindings.areas,csv?await load(csv):'');
 await save(dir,'kraken-local.csv',output);
 console.log('kraken-local.csv im Abrufordner über die normale Kraken-CSV-Vorschau prüfen und bestätigen.');
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 run(process.argv.slice(2)).catch(error=>{
  console.error(error instanceof LocalError?error.message:'Abruf oder Prüfung fehlgeschlagen. Dateien, Berechtigungen und Quellformat prüfen.');
  process.exitCode=1;
 });
}
