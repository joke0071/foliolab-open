/** Local review of recorded Spot REST /private/Ledgers responses. */
import {krakenLedgerReview} from './kraken-ledger.js';
import {parseUnambiguousJSON} from './strict-json.js';

export const KRAKEN_LEDGER_API_MAX_BYTES=2_000_000;
const MAX_PAGES=100;
const MAX_ENTRIES=50;
const STRING_FIELDS=['refid','type','subtype','aclass','asset','amount','fee','balance'];
const ENTRY_FIELDS=[...STRING_FIELDS,'time'];
const FIELD_LIMIT=300;
const CURSOR_LIMIT=4096;
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const fields=(value,allowed)=>record(value)&&Object.keys(value).every(key=>allowed.includes(key));
const sourceString=value=>typeof value==='string'&&value.length<=FIELD_LIMIT&&!/[\u0000-\u001f]/.test(value);
const cursorToken=value=>typeof value==='string'&&value.length>0&&value.length<=CURSOR_LIMIT;
const schemaError=page=>Error('Kraken-API: ungültiges Ledgers-Antwortformat auf Seite '+page+'.');

function readPage(response,page){
 if(!record(response)||!Array.isArray(response.error)||!response.error.every(e=>typeof e==='string'))throw schemaError(page);
 if(response.error.length)throw Error('Kraken-API: Seite '+page+' enthält API-Fehlermeldungen.');
 const {result}=response;
 if(!fields(response,['error','result'])||!fields(result,['ledger','count','cursor'])||!record(result.ledger)||
    (result.count!=null&&(!Number.isSafeInteger(result.count)||result.count<0)))throw schemaError(page);
 const {cursor}=result;
 if(cursor!=null&&(!fields(cursor,['next'])||(cursor.next!=null&&!cursorToken(cursor.next))))throw schemaError(page);
 const entries=Object.entries(result.ledger);
 if(entries.length>MAX_ENTRIES)throw schemaError(page);
 return {entries,next:cursor?.next??null,count:result.count};
}

function observation(txid,entry,page,line){
 const validTime=typeof entry?.time==='number'&&Number.isFinite(entry.time)&&entry.time>=0&&entry.time<253402300800;
 if(!sourceString(txid)||!txid||txid!==txid.trim()||!fields(entry,ENTRY_FIELDS)||!validTime||
    !STRING_FIELDS.every(key=>sourceString(entry[key])))throw schemaError(page);
 // Kraken's numeric Unix time may carry subsecond precision. Keep its parsed
 // value for inspection and display the UTC second separately.
 const timestampUTC=new Date(Math.floor(entry.time)*1000).toISOString().replace('.000Z','Z');
 const values={...entry,txid,time:String(entry.time)};
 // Kraken documents fee and amount in the entry asset for currency ledgers.
 const feeAsset=entry.aclass==='currency'&&entry.asset.trim()===entry.asset&&entry.asset?entry.asset:null;
 return {line,page,values,timestampUTC,feeAsset};
}

/** One raw response or [{cursor: null, response}, {cursor: previousNext, response}, ...]. */
export function parseKrakenLedgerResponse(text){
 if(typeof text!=='string'||new TextEncoder().encode(text).length>KRAKEN_LEDGER_API_MAX_BYTES)
  throw Error('Kraken-API: maximal 2 MB JSON erlaubt.');
 let capture;
 try{
  capture=parseUnambiguousJSON(text,()=>Error('Mehrdeutige JSON-Schlüssel oder zu tiefe Verschachtelung.'));
 }catch(error){
  if(error instanceof SyntaxError)throw Error('Kraken-API: ungültiges JSON.');
  throw error;
 }
 const chain=Array.isArray(capture),pages=chain?capture:[{response:capture}];
 if(!pages.length||pages.length>MAX_PAGES)throw Error('Kraken-API: 1 bis 100 Antwortseiten erforderlich.');
 const rows=[],seen=new Set();
 let next=null;
 for(const [index,item] of pages.entries()){
  const page=index+1;
  if(chain&&(!fields(item,['cursor','response'])||item.cursor!==next||(index>0&&next===null)))
   throw Error('Kraken-API: Cursor passt nicht zur vorherigen Seite (Seite '+page+').');
  const data=readPage(item.response,page);
  if((chain||data.next!==null)&&data.count!=null)throw schemaError(page);
  next=data.next;
  if(next!==null){
   if(seen.has(next))throw Error('Kraken-API: wiederholter Seiten-Cursor.');
   seen.add(next);
  }
  for(const [txid,entry] of data.entries)rows.push(observation(txid,entry,page,rows.length+1));
 }
 const status=next!==null?'has-next':chain?'chain-end':'single-page';
 return krakenLedgerReview(rows,{pages:pages.length,status});
}
