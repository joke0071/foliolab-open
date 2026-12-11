import {purchaseReceiptBookings} from './unified-bitcoin.js';
import {linkedDetailAnchor} from './section-views.js';
import {closeModal} from './modal.js';
import {parseBittrEvidence,previewPurchaseEvidence,confirmPurchaseEvidence,unlinkPurchaseEvidence} from './purchase-evidence.js';
import {escapeHTML as esc,money} from './model.js';
/** Existing wallet dialog, existing canonical commit. No document/network persistence. */
export function createPurchaseEvidenceUI({host,getModel,getContext,commit,isBusy}){
 let pending=[],baseline=null,limit=30,working=false;
 host.innerHTML='<details><summary>Kaufbelege ergänzen</summary><p class="small-help">Bittr-CSV lokal prüfen und mit bestätigten Bitcoin-Eingängen verknüpfen. Die Zuordnung ergänzt Zahlungsbelege; Bestand, Buchungen und steuerliche Kostenbasis bleiben unverändert.</p><label class="field"><span>Bittr-Kaufbelege (CSV)</span><input type="file" accept=".csv,text/csv" data-evidence="file"></label><p role="status" aria-live="polite" data-evidence="status"></p><div data-evidence="preview"></div><button type="button" class="btn outline" data-evidence="save" hidden>Kaufbelege übernehmen (ohne Zuordnung)</button><button type="button" class="btn light" data-evidence="discard" hidden>Vorschau verwerfen</button></details>';
 const el=k=>host.querySelector('[data-evidence="'+k+'"]');
 host.addEventListener('click',event=>{
  const link=event.target.closest('[data-linked-detail="booking"]');
  if(!link||event.button!==0||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey)return;
  if(!closeModal(host.closest('dialog'),{restoreFocus:false})){event.preventDefault();return;}
 });
 const status=t=>{el('status').textContent=t;};
 function current(){if(baseline!==null&&JSON.stringify(getModel())!==baseline)throw Error('Datenstand geändert. Vorschau neu öffnen und prüfen.');}
 async function apply(operation){
  if(working||isBusy())return;working=true;for(const b of host.querySelectorAll('button,input,select'))b.disabled=true;
  try{current();await commit(operation());pending=[];baseline=null;status('Gespeichert. Bestand und Finanzbuchungen unverändert.');render();}catch(e){status('Nicht gespeichert: '+e.message);}finally{working=false;for(const b of host.querySelectorAll('button,input,select'))b.disabled=false;}
 }
 function render(){
  const {session,accountId,bitcoin}=getContext();host.hidden=!bitcoin;if(!bitcoin)return;
  const groups=previewPurchaseEvidence(getModel(),pending,session,accountId),labels={exact:'Exakt abgeglichen – Bestätigung erforderlich',proposal:'Vorschlag – Bestätigung erforderlich',ambiguous:'Mehrdeutig – eigene Ausgänge auswählen',unmatched:'Offen – bestätigte Historie fehlt oder kein passender Eingang',conflict:'Konflikt – Historie und Zuordnung prüfen',linked:'Exakt zugeordnet'};
  const links=purchaseReceiptBookings(getModel()),archived=new Set(getModel().bookingPresentation?.archivedIds);
  const journalLinks=r=>(pending.length?[]:links.get(r.id)||[]).map(b=>'<p>'+linkedDetailAnchor('booking',b.id,'Kaufbuchung vom '+b.date+' · '+b.positionName+' · '+b.id+(archived.has(b.id)?' · archiviert':''))+'</p>').join('');
  el('save').hidden=!pending.length;el('discard').hidden=!pending.length;
  el('preview').innerHTML=groups.length?'<p>'+groups.reduce((n,g)=>n+g.receipts.length,0)+' Käufe · '+money(groups.reduce((n,g)=>n+Number(g.fiatEUR),0))+' belegte EUR-Ausgaben · '+groups.filter(g=>g.status==='linked').length+' Gruppen zugeordnet</p>'+groups.slice(0,limit).map((g,index)=>'<details><summary>'+esc(g.receipts[0].timestamp.slice(0,10))+' · '+esc(g.netBTC)+' BTC · '+esc(labels[g.status])+'</summary><p>'+g.receipts.length+' Kaufbeleg(e) · '+money(Number(g.fiatEUR))+' inkl. Servicegebühren. Kein steuerlich bestätigter Einstandswert.</p><ul>'+g.receipts.map(r=>'<li data-purchase-receipt="'+esc(r.id)+'">'+esc(r.timestamp)+' · '+money(Number(r.fiatEUR))+' · netto '+esc(r.netBTC)+' BTC · Service '+money(Number(r.serviceFeeEUR))+' · Netzwerk '+esc(r.miningFeeBTC)+' BTC'+journalLinks(r)+'</li>').join('')+'</ul><a target="_blank" rel="noopener noreferrer" href="https://blockstream.info/tx/'+esc(g.txid)+'">Bitcoin-Transaktion</a>'+(g.linkedReceiptIds.length?'<button type="button" class="btn light" data-unlink="'+index+'">Zuordnung lösen</button>':session?'<label class="field"><span>Eigene bestätigte Empfangsausgänge (Mehrfachauswahl möglich)</span><select multiple size="3" data-outputs="'+index+'">'+session.events.filter(e=>e.accountId===accountId&&e.type==='incoming'&&e.locator.kind==='vout'&&e.status==='confirmed').slice(0,1000).map(e=>'<option value="'+esc(e.id)+'"'+(g.events.some(x=>x.id===e.id)?' selected':'')+'>'+esc(e.timestamp?.slice(0,10)||'')+' · '+esc(e.quantityBaseUnits)+' sat · '+esc(e.txid.slice(0,10))+'… #'+esc(e.locator.index)+'</option>').join('')+'</select></label><p class="small-help">Ausgewählte Empfangsmengen müssen exakt übereinstimmen. Change und Eigenüberträge sind ausgeschlossen. Bei Konflikten zuerst vorhandene Zuordnung lösen oder Historie neu prüfen.</p><button type="button" class="btn outline" data-link="'+index+'">Zuordnung bestätigen</button>':'<p>Wallet-Historie zuerst abrufen, prüfen und übernehmen. Belege können vorab ohne Zuordnung gespeichert werden.</p>')+'</details>').join('')+(groups.length>limit?'<button type="button" class="btn light" data-evidence="more">Weitere Käufe</button>':''):'<p class="small-help">Noch keine Kaufbelege. Frühere Eingänge ohne Beleg behalten unbekannte Anschaffungsausgaben.</p>';
  for(const b of host.querySelectorAll('[data-link]'))b.onclick=()=>{const i=Number(b.dataset.link),g=groups[i],selection=host.querySelector('[data-outputs="'+i+'"]');apply(()=>confirmPurchaseEvidence(getModel(),{receipts:pending,receiptIds:g.receipts.map(r=>r.id),eventIds:[...selection.selectedOptions].map(o=>o.value),session,accountId,confirmed:true}));};
  for(const b of host.querySelectorAll('[data-unlink]'))b.onclick=()=>apply(()=>unlinkPurchaseEvidence(getModel(),groups[Number(b.dataset.unlink)].linkedReceiptIds[0]));
  el('more')?.addEventListener('click',()=>{limit+=30;render();});
 }
 el('file').onchange=async()=>{
  if(isBusy()||working)return;const file=el('file').files[0];if(!file)return;
  const before=JSON.stringify(getModel());try{if(file.size>2e6)throw Error('CSV größer als 2 MB.');const parsed=parseBittrEvidence(await file.text());if(before!==JSON.stringify(getModel()))throw Error('Datenstand geändert. Datei erneut auswählen.');pending=parsed.receipts;baseline=before;limit=30;render();status(parsed.receipts.length+' Käufe geprüft · '+parsed.duplicates+' identische Dubletten ausgelassen. Noch nicht gespeichert.');}catch(e){pending=[];baseline=null;render();status('Keine Übernahme: '+e.message);}finally{el('file').value='';}
 };
 el('save').onclick=()=>apply(()=>confirmPurchaseEvidence(getModel(),{receipts:pending,confirmed:true}));
 el('discard').onclick=()=>{pending=[];baseline=null;render();status('Vorschau verworfen.');};
 return {reveal(receiptId){
 const {session,accountId}=getContext(),groups=previewPurchaseEvidence(getModel(),[],session,accountId);
 const index=groups.findIndex(g=>g.receipts.some(r=>r.id===receiptId));
 if(index<0)return;
 limit=Math.max(limit,index+1);render();
 const row=[...host.querySelectorAll('[data-purchase-receipt]')].find(el=>el.dataset.purchaseReceipt===receiptId);
 if(!row)return;
 for(let parent=row.parentElement;parent&&host.contains(parent);parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;
 row.tabIndex=-1;row.focus();row.scrollIntoView({block:'center'});
 },refresh(){pending=[];baseline=null;limit=30;render();status('');}};
}
