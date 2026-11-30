/** One ephemeral composition of existing provider planners. No storage or network. */
import {importCSV} from './csv-import.js';
import {CSV_MAX_BYTES,CSV_MAX_FILES,CSV_MAX_ROWS,inspectCSVBytes} from './csv-intake.js';
import {combineUnifiedBitcoinDocuments,previewUnifiedBitcoin,confirmUnifiedBitcoin} from './unified-bitcoin.js';
import {previewKrakenImport,confirmKrakenImport} from './kraken-import.js';
import {previewBitpandaImport,confirmBitpandaImport} from './bitpanda-import.js';
import {inspectFlatexNetPairs,inspectFlatexFundingGroups} from './flatex-net-settlement.js';
import {prepareNativeFlatexPreview} from './flatex-backfill.js';
import {sourceDigest} from './import-identity.js';
import {backup,safeImport} from './model.js';
import {ledgerQuantityAudit} from './transactions.js';
import {units,exact} from './decimal.js';
const digest=v=>sourceDigest(JSON.stringify(v));
function validateSelection(files,size){
 if(!Array.isArray(files)||!files.length||files.length>CSV_MAX_FILES)throw Error('Bitte 1 bis 20 CSV-Dateien auswählen.');
 if(files.some(file=>size(file)>CSV_MAX_BYTES))throw Error('Je Datei sind höchstens 2 MB erlaubt.');
}
export function readSharedImportFiles(files){
 validateSelection(files,file=>file.bytes?.byteLength??file.text?.length??0);
 const documents=files.map(file=>inspectCSVBytes(file.bytes??new TextEncoder().encode(file.text),
  {name:String(file.name||'CSV'),category:file.category}));
 const rejected=documents.find(file=>file.failed||file.kind==='unknown');
 if(rejected)throw Error(rejected.name+': '+(rejected.findings[0]?.message??'Nicht unterstütztes CSV-Format.'));
 return {...sharedImportSources(documents),documents};
}

/** The existing confirmed writer uses its own limits and supports native providers. */
export function canReviewSharedImport(documents){
 return documents.length>0&&documents.every(file=>!file.failed&&['flatex','bitpanda','kraken','bittr','ledger'].includes(file.kind))&&
  documents.reduce((n,file)=>n+file.rows,0)<=CSV_MAX_ROWS;
}
export function sharedImportSources(documents){
 const byKind=kind=>documents.filter(file=>!file.failed&&file.kind===kind);
 const bitcoin=byKind('bittr').concat(byKind('ledger'));
 return {
  files:documents.map(({name,kind,rows})=>({name,kind,rows})),
  flatex:byKind('flatex').map(({name,document})=>({name,document})),
  kraken:byKind('kraken').map(file=>file.document),
  bitpanda:byKind('bitpanda').map(file=>file.document),
  bitcoin:canReviewSharedImport(documents)?combineUnifiedBitcoinDocuments(bitcoin.map(file=>file.document)):{receipts:[],operations:[]}
 };
}

function freezeDocument(value){
 if(value&&typeof value==='object'&&!Object.isFrozen(value)){
  for(const child of Object.values(value))freezeDocument(child);
  Object.freeze(value);
 }
 return value;
}

/** Both file pickers and drop targets use this disposable, local module worker. */
export function createCSVAnalysis(onProgress){
 let active;
 function cancel(){active?.finish();}
 function read(files){
  cancel();
  validateSelection(files,entry=>entry.file.size);
  return new Promise((resolve,reject)=>{
   const worker=new Worker(new URL('./csv-intake-worker.js',import.meta.url),{type:'module'});
   const documents=[];
   const finish=(result,error)=>{
    if(active?.worker!==worker)return;
    active=null;worker.terminate();
    if(error)reject(error);else resolve(result);
   };
   active={worker,finish};
   worker.onmessage=({data})=>{
    if(active?.worker!==worker)return;
    // The native Flatex evidence validators require their immutable parser result.
    // Structured clone loses that property.
    if(data.kind==='flatex'&&data.document)freezeDocument(data.document);
    documents.push(data);
    onProgress(documents.length,files.length);
    if(documents.length===files.length)finish(documents);
   };
   worker.onerror=()=>finish(undefined,Error('Lokale CSV-Analyse konnte nicht gestartet oder abgeschlossen werden.'));
   worker.onmessageerror=()=>finish(undefined,Error('CSV-Analyse konnte das Ergebnis nicht übermitteln.'));
   onProgress(0,files.length);
   worker.postMessage(files);
  });
 }
 return {read,cancel};
}
export function sharedSourceKey(sources){return digest(sources);}
/** Re-run every provider against the preceding draft. Individual reviews never save. */
export function previewSharedImport(model,sources,choices,{at=new Date().toISOString()}={}){
 if(!canReviewSharedImport(sources.files))throw Error('Diese Auswahl steht zur Formatanalyse bereit. Der bestehende Buchungsabgleich benötigt unterstützte Originalformate innerhalb seines Prüfumfangs.');
 const baseline=JSON.stringify(model),sourceKey=sharedSourceKey(sources),choiceKey=digest(choices),reports=[];
 let draft=structuredClone(model);
 const bitcoin=sources.files.some(f=>['bittr','ledger'].includes(f.kind));
 if(bitcoin){
  const c=choices.bitcoin;if(!c?.confirmed)throw Error('Bittr / Ledger: Wallet, Finanzierung und offene Bereiche prüfen.');
  const p=previewUnifiedBitcoin(draft,sources.bitcoin,c.positionId);
  draft=confirmUnifiedBitcoin(draft,sources.bitcoin,c.positionId,{...c,baseline:p.baseline,at});
  reports.push({provider:'Bittr / Ledger Live',ready:p.newCount,duplicates:p.groups.filter(g=>g.status==='existing').length,excluded:p.excluded,details:p.groups.map(g=>({id:g.id,status:g.status,text:g.netBTC+' BTC · '+g.fiatEUR+' EUR · Netzwerkabzug '+g.receipts.map(r=>r.miningFeeBTC).join(' + ')+' BTC bereits enthalten'})),note:p.unknownIncoming+' weitere Eingänge mit unbekannten Kosten. BTC-Bestand unverändert. Fehlende Wallets und Staking bleiben unbekannt.'});
 }
 if(sources.kraken.length){
  const c=choices.kraken;if(!c?.confirmed||c.operation==='withdraw')throw Error('Kraken: Importauswahl ausdrücklich prüfen.');
  const p=previewKrakenImport(draft,sources.kraken,c.assignments,c);
  if(p.issues.length)throw Error('Kraken: '+p.issues.map(i=>i.message).join(' '));
  draft=confirmKrakenImport(draft,sources.kraken,c.assignments,{...c,baseline:p.baseline});
  reports.push({provider:'Kraken',ready:p.ready,duplicates:p.duplicates,excluded:p.excluded,details:p.groups.map(g=>({id:g.id,status:g.status,text:g.message||g.actions?.map(a=>a.type+' · '+(a.quantityExact??a.quantity??'')+' · '+(a.notes||'')).join('; ')||'Bereits vorhanden'})),note:'Interne Transfers brauchen passende Gegenbelege. Gebühren und Hauptbetrag bleiben getrennt; keine automatische externe Finanzierung.'});
 }
 if(sources.bitpanda.length){
  const c=choices.bitpanda;if(!c?.confirmed||c.operation==='withdraw')throw Error('Bitpanda: Importauswahl ausdrücklich prüfen.');
  const p=previewBitpandaImport(draft,sources.bitpanda,c.assignments,c);
  if(p.issues.length)throw Error('Bitpanda: '+p.issues.map(i=>i.message).join(' '));
  draft=confirmBitpandaImport(draft,sources.bitpanda,c.assignments,{...c,baseline:p.baseline});
  reports.push({provider:'Bitpanda',ready:p.ready,duplicates:p.duplicates,excluded:p.excluded,details:p.groups.map(g=>({id:g.id,status:g.status,text:g.message||g.actions?.map(a=>a.type+' · '+(a.quantityExact??a.quantity??'')+' · '+(a.notes||'')).join('; ')||'Bereits vorhanden'})),note:'Endbestände und Gebührenmodus geprüft. Ungeklärte Transfers und Staking bleiben offen.'});
 }
 if(sources.flatex.length){
  const c=choices.flatex;if(!c?.confirmed||!['append','backfill','net','net-backfill','net-augment','net-reconcile','net-funding'].includes(c.options?.mode))throw Error('Flatex: Zuordnung und Importmodus prüfen.');
  const inspection=(c.options.mode==='net-funding'?inspectFlatexFundingGroups:inspectFlatexNetPairs)(sources.flatex.map(f=>f.document)),funded=c.options.mode==='net-funding'?inspection.fundingGroups.filter(f=>c.options.selectedIds?.includes(f.settlement.id)).length:0,excluded=c.options.mode.startsWith('net')?Math.max(0,inspection.reviewCount-funded)+inspection.pairs.filter(p=>!c.options.selectedIds?.includes(p.id)).length:0;
  if(excluded&&!c.partialConfirmed)throw Error('Flatex: ungeklärte und nicht ausgewählte Restgruppen ausdrücklich offen lassen.');
  const p=prepareNativeFlatexPreview(draft,sources.flatex.map(f=>f.document),c.assignments,c.options);
  if(!p.eligible)throw Error('Flatex: '+p.reason);
  if(p.preview.ready||p.preview.evidenceUpdates)importCSV(draft,p.preview);
  reports.push({provider:'Flatex AT',ready:p.preview.ready,duplicates:p.preview.duplicates,excluded,details:p.preview.rows.map(r=>({id:String(r.line),status:r.status,text:r.row?.netFunding?(r.row.netFundingMember==='funding'?'Externer Kapitalzufluss +'+r.row.netFunding.cashExact+' EUR · Buchtag '+r.row.netFunding.date+' · Valuta '+r.row.netFunding.valueDate+' · Girokonto außerhalb · kein Gewinn':'Interner Kauf · Brutto '+r.row.netFunding.settlement.grossExact+' EUR · Cashbelastung '+r.row.netFunding.settlement.cashExact+' EUR · Buchtag '+r.row.netFunding.settlement.date+' · Valuta '+r.row.netFunding.settlement.valueDate+' · Differenz '+r.row.netFunding.settlement.differenceExact+' EUR ungeklärt'):[2,3].includes(r.row?.netSettlement?.version)?(r.row.netMember==='cash'?'Gemeinsamer Cashbeleg · '+r.row.netSettlement.cashExact+' EUR · Gruppendifferenz '+r.row.netSettlement.differenceExact+' EUR ungeklärt':r.row.netMember?.startsWith('fill-')?'Ausführung '+(Number(r.row.netMember.slice(-1))+1)+' · '+r.row.quantityExact+' Stück · Kurs '+r.row.unitPriceExact+' EUR · Brutto '+r.row.grossExact+' EUR · kein Einzelcash oder Kostenansatz':'Vollständige '+r.row.netSettlement.version+':1-Gruppe bereits vorhanden'):r.row?.netSettlement?['Order '+r.row.netSettlement.orderReference,'Brutto '+r.row.netSettlement.grossExact+' EUR','Nettocash '+r.row.netSettlement.cashExact+' EUR','ungeklärte Differenz '+r.row.netSettlement.differenceExact+' EUR'].join(' · '):r.row?.notes||r.message||'Geprüfte Quellzeile'})),note:'Nettocash, Brutto und ungeklärte Differenz getrennt. Gebühren, Steuern und Kosten bleiben unbekannt.'});
 }
 if(!reports.length)throw Error('Keine unterstützte Quelle ausgewählt.');
 if(!ledgerQuantityAudit(draft).ok)throw Error('Gemeinsamer Journalabgleich fehlgeschlagen.');
 safeImport(JSON.parse(backup(draft,{includeHistory:true})));
 if(JSON.stringify(model)!==baseline)throw Error('Vorschau hat den Ausgangsstand verändert.');
 const impacts=draft.positions.flatMap(p=>{const old=model.positions.find(o=>o.id===p.id);if(!old)return [];const before=String(old.quantityExact??old.quantity),after=String(p.quantityExact??p.quantity);return before===after?[]:[{id:p.id,name:p.name,symbol:p.symbol||p.currency,before,after,delta:exact(units(after)-units(before))}];});
 return {baseline,sourceKey,choiceKey,at,reports,impacts,simulated:draft,draftKey:digest(draft),changed:JSON.stringify(draft)!==baseline};
}
export function confirmSharedImport(model,sources,choices,plan,{confirmed=false,backupConfirmed=false}={}){
 if(!confirmed||!backupConfirmed||!plan||plan.baseline!==JSON.stringify(model)||plan.sourceKey!==sharedSourceKey(sources)||plan.choiceKey!==digest(choices))throw Error('Gemeinsame Vorschau, Backup und Zustimmung erneut bestätigen.');
 if(digest(plan.simulated)!==plan.draftKey||!plan.changed)throw Error('Gemeinsamer Entwurf geändert oder keine neuen Wirkungen. Erneut prüfen.');
 const draft=structuredClone(plan.simulated);
 safeImport(JSON.parse(backup(draft,{includeHistory:true})));
 if(!ledgerQuantityAudit(draft).ok)throw Error('Gemeinsamer Journalabgleich fehlgeschlagen.');
 return draft;
}
