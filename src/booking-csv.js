import {CSV_MAX_BYTES,CSV_MAX_ROWS,FOLIOLAB_BOOKING_HEADERS} from './csv-intake.js';
import {sourceDigest} from './import-identity.js';
import {backup,migratePortfolio,storedPortfolio,SETUP_DATA_VERSION,OBSERVATION_DATA_VERSION} from './model.js';

const format='foliolab-bookings';
const version='1';
const collections={
 provider:['providers','id'],
 account:['accounts','id','providerId'],
 position:['positions','id','accountId'],
 opening:['openingPositions','positionId','positionId'],
 booking:['bookings','id','positionId'],
 journal:['journalEntries','id'],
 funding:['externalCashFlows','id'],
};
const optional=['bookingPresentation','csvSourceState','purchaseEvidence','flatexNetRemovals','holdingObservations'];

function recordKey(id){
 return id?'id:'+JSON.stringify(id):'';
}

function recordsFor(model){
 const records=[];
 for(const [kind,[field,key,parent]] of Object.entries(collections)){
  for(const entry of model[field])records.push([kind,recordKey(entry[key]),parent?recordKey(entry[parent]):'',entry]);
 }
 for(const session of model.walletHistory?.sessions??[]){
  const {quotes,...evidence}=session;
  records.push(['wallet-evidence',recordKey(session.id),recordKey(session.walletKey),evidence]);
 }
 for(const field of optional){
  if(model[field]!==undefined)records.push(['evidence',field,'',model[field]]);
 }
 return records;
}

function payloadFor(model){
 // Booking exchange excludes both allocation plans. Keep its economic version.
 const {etfPlans,...economic}=model;
 const data=storedPortfolio(economic);
 return {
  dataVersion:data.version,
  ...(data.version===SETUP_DATA_VERSION?{setupBaseVersion:data.setupBaseVersion}:{}),
  ...(data.version===OBSERVATION_DATA_VERSION?{observationBaseVersion:data.observationBaseVersion}:{}),
  flowTrackingSince:model.performanceFlowTrackingSince,
  journalHistoryVersion:model.journalHistoryVersion,
 };
}

function recordDigest(payload,records){
 return sourceDigest(JSON.stringify([format,version,payload,records]));
}

function quote(value){
 return '"'+String(value).replaceAll('"','""')+'"';
}

export function writeBookingCSV(model,{checkProjection}={}){
 const normalized=migratePortfolio(JSON.parse(backup(model,{includeHistory:true}))).model;
 const records=recordsFor(normalized);
 const payload=payloadFor(normalized);
 checkProjection?.({payload,records});
 const manifest=['manifest',recordDigest(payload,records),'',payload];
 const text=[FOLIOLAB_BOOKING_HEADERS.join(','),...[manifest,...records].map(([kind,id,parent,entry])=>
  [format,version,kind,id,parent,JSON.stringify(entry)].map(quote).join(','))].join('\r\n')+'\r\n';
 if(records.length+1>CSV_MAX_ROWS||new TextEncoder().encode(text).byteLength>CSV_MAX_BYTES){
  throw Error('Der Buchungs-CSV-Export überschreitet 5.000 Datensätze oder 2 MB. Für dieses Portfolio den Backup-Export verwenden.');
 }
 return text;
}

function parsePayload(row){
 try{return JSON.parse(row.payloadJSON);}
 catch{throw Error('Buchungs-CSV enthält ungültige JSON-Daten.');}
}

export function readBookingCSV(document){
 const rows=document?.rows;
 if(!Array.isArray(rows)||!rows.length||rows.length>CSV_MAX_ROWS||
  rows.some(row=>row.format!==format||row.version!==version)){
  throw Error('Nicht unterstützte Buchungs-CSV-Version oder fehlende Datensätze.');
 }
 const [manifest,...entries]=rows;
 const metadata=parsePayload(manifest);
 const setup=metadata?.dataVersion===SETUP_DATA_VERSION;
 const keys=Object.keys(metadata??{}).sort().join(',');
 const observed=metadata?.dataVersion===OBSERVATION_DATA_VERSION;
 const valid=observed?keys==='dataVersion,flowTrackingSince,journalHistoryVersion,observationBaseVersion':setup?keys==='dataVersion,flowTrackingSince,journalHistoryVersion,setupBaseVersion':
  [3,4,5,6].includes(metadata?.dataVersion)&&['dataVersion,flowTrackingSince','dataVersion,flowTrackingSince,journalHistoryVersion'].includes(keys);
 if(manifest.recordKind!=='manifest'||manifest.parentId!==''||!valid){
  throw Error('Buchungs-CSV enthält einen ungültigen Kopfdatensatz.');
 }
 const model={version:metadata.dataVersion,journalHistoryVersion:metadata.journalHistoryVersion,performanceFlowTrackingSince:metadata.flowTrackingSince,snapshots:[]};
 if(setup)model.setupBaseVersion=metadata.setupBaseVersion;
 if(observed)model.observationBaseVersion=metadata.observationBaseVersion;
 for(const [field] of Object.values(collections))model[field]=[];
 const seen=new Set();
 const records=entries.map(row=>{
  const {recordKind:kind,id,parentId}=row;
  const payload=parsePayload(row);
  const key=JSON.stringify([kind,id]);
  if(!id||seen.has(key))throw Error('Buchungs-CSV enthält einen leeren oder doppelten Schlüssel.');
  seen.add(key);
  if(kind==='evidence'&&optional.includes(id)&&parentId===''){
   model[id]=payload;
  }else if(kind==='wallet-evidence'){
   if(!payload||recordKey(payload.id)!==id||recordKey(payload.walletKey)!==parentId||Object.hasOwn(payload,'quotes')){
    throw Error('Buchungs-CSV enthält einen widersprüchlichen Walletbeleg.');
   }
   model.walletHistory??={schema:1,sessions:[],pending:[]};
   model.walletHistory.sessions.push(payload);
  }else if(Object.hasOwn(collections,kind)){
   const [field,identity,parent]=collections[kind];
   if(!payload||recordKey(payload[identity])!==id||(parent?recordKey(payload[parent]):'')!==parentId){
    throw Error('Buchungs-CSV enthält einen widersprüchlichen Datensatzbezug.');
   }
   model[field].push(payload);
  }else throw Error('Buchungs-CSV enthält eine unbekannte Datensatzart.');
  return [kind,id,parentId,payload];
 });
 if(manifest.id!==recordDigest(metadata,records))throw Error('Buchungs-CSV ist unvollständig oder wurde verändert.');
 return migratePortfolio(model).model;
}

export function previewBookingCSV(model,document){
 const draft=readBookingCSV(document);
 const normalized=migratePortfolio(JSON.parse(backup(model,{includeHistory:true}))).model;
 if(recordDigest(payloadFor(normalized),recordsFor(normalized))===recordDigest(payloadFor(draft),recordsFor(draft))){
  return {draft:null,bookings:draft.bookings.length};
 }
 if(Object.values(collections).some(([field])=>model[field].length)||optional.some(field=>model[field]!==undefined)||
  model.snapshots.length||Object.keys(model.priceHistories).length||model.walletHistory){
  throw Error('Für diese Buchungs-CSV ein leeres FolioLab-Profil verwenden. Der aktuelle Datenstand bleibt erhalten.');
 }
 draft.settings=structuredClone(model.settings);
 // Protection belongs to the empty destination, never to the CSV.
 if(normalized.etfPlans?.size===0)draft.etfPlans=new Map();
 return {draft,bookings:draft.bookings.length};
}
