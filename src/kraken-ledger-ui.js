/** Existing disclosure/CSV styles; source values are always escaped text. */
import {escapeHTML as esc} from './model.js';
const tradeStatus={matched:'Exakt zugeordnet',unlinked:'Nicht zuordenbar',incomplete:'Unvollständig',conflict:'Widersprüchlich'};
const show=v=>esc(v==null||v===''?'unbekannt':String(v).length>300?String(v).slice(0,300)+' (Anzeige gekürzt)':String(v));

function coverage({pages,status}){
 return '<p class="small-help">'+pages+' Antwortseite(n) · '+{
  'has-next':'Eine Folgeseite fehlt.',
  'chain-end':'Cursor-Kette endet in dieser Datei. Konto und Filterumfang bleiben offen.',
  'single-page':'Einzelseite. Umfang der ursprünglichen Abfrage unbekannt.'
 }[status]+'</p>';
}

export function krakenTradesComparisonMarkup(comparison,limit){
 const {results,repeated,pagination}=comparison;
 const source=pagination?'TradesHistory':'Trades-CSV';
 const counts={matched:0,unlinked:0,incomplete:0,conflict:0};
 for(const {status} of results)counts[status]++;
 const summary=Object.entries(counts).map(([status,count])=>count+' '+tradeStatus[status].toLowerCase()).join(' · ');
 const rows=results.slice(0,limit).map(fill=>'<details class="performance-details"><summary><span>'+
  show(fill.id)+' · '+show(fill.pair)+' · '+tradeStatus[fill.status]+'</span></summary><div class="performance-details-body">'+
  '<p>'+show(fill.reason)+'</p>'+
  '<p>'+source+' · Richtung '+show(fill.type)+' · Basisvolumen '+show(fill.vol)+' · Betrag in Kurswährung '+show(fill.cost)+'</p>'+
  (fill.ledgerIds.length?'<p>Ledger-IDs '+show(fill.ledgerIds.join(', '))+'</p>':'')+
  (fill.pages.length>1?'<p>'+fill.pages.length+' Vorkommen dieser Fill-ID.</p>':'')+
  (fill.ledgerFees?'<p>Gebühr laut '+source+' '+show(fill.tradeFee.amount)+' '+show(fill.tradeFee.asset)+
   '</p><p>Gebühren laut Ledger</p>'+(fill.ledgerFees.length?'<ul>'+fill.ledgerFees.map(fee=>
    '<li>'+show(fee.amount)+' '+show(fee.asset)+' · '+show(fee.id)+'</li>').join('')+'</ul>':'<p>Keine Gebühr im Ledger ausgewiesen.</p>'):'')+
  '</div></details>').join('');
 return '<section class="kraken-ledger-preview"><h3>'+source+'-Abgleich</h3>'+(pagination?coverage(pagination):'')+
  '<p>'+summary+(repeated?' · '+repeated+' weitere Vorkommen derselben Fill-ID':'')+'</p>'+
  (results.length?rows:(pagination?'<p>Die geladenen TradesHistory-Seiten enthalten keine Fills.</p>':'<p>Die CSV enthält keine Fills.</p>'))+
  (results.length>limit?'<button type="button" id="krakenTradesShowMore" class="btn outline">Weitere '+Math.min(50,results.length-limit)+' Fills anzeigen</button>':'')+'</section>';
}

export function krakenLedgerMarkup(preview,{limit=50,comparison}={}){
 const api=preview?.kind==='kraken-ledger-api-preview';
 if((!api&&preview?.kind!=='kraken-ledger-preview')||preview.writeEnabled!==false||!Number.isSafeInteger(limit)||limit<1||limit>5000)throw Error('Ungültige Kraken-Anzeige.');
 const counts=new Map();for(const group of preview.groups)for(const line of group.lines)counts.set(line,group.lines.length);
 const rows=preview.rows.slice(0,limit).map(row=>{
  const v=row.values,n=row.numbers;
  const location=api?'Seite '+row.page+' · Beleg '+row.line:'Zeile '+row.line;
  const feeAsset=api?row.feeAsset:v.feecurrency;
  const status=comparison?.byLedger.get(v.txid);
  return '<details class="performance-details"><summary><span>'+show(location+' · '+(row.timestampUTC??v.time)+' · '+v.type+' · '+(n.amount??'unbekannt')+' '+v.asset)+'</span></summary><div class="performance-details-body">'+
   '<p>'+show(row.meaning)+'</p><p>Ledger-ID: '+show(v.txid)+' · Referenzgruppe: '+show(v.refid)+' · '+counts.get(row.line)+' Zeile(n) dieser Gruppe.'+
   (status?'':' Keine feste Handelszuordnung.')+'</p>'+
   (status?'<p>'+(comparison.pagination?'TradesHistory':'Trades-CSV')+'-Abgleich · '+tradeStatus[status]+'</p>':'')+
   '<p>Klasse / Subklasse: '+show(v.aclass)+' / '+show(v.subclass)+' · Wallet: '+show(v.wallet)+' · Subtyp: '+show(v.subtype)+'</p>'+
   '<p>Menge: '+show(n.amount)+' '+show(v.asset)+' · Gebühr: '+show(n.fee)+' '+show(feeAsset)+' · Folgesaldo: '+show(n.balance)+' '+show(v.asset)+'. Kein unabhängiger Bestandsnachweis.</p>'+
   (api?'<p>Saldoänderung (Menge abzüglich Gebühr): '+show(row.deltaExact)+' '+show(v.asset)+' · EUR-Gegenwert unbekannt.</p>':
    '<p>USD-Zusatzwerte laut Export (Menge / Gebühr / Saldo): '+show(n.amountusd)+' / '+show(n.feeusd)+' / '+show(n.balanceusd)+'. Keine EUR-, Kurs- oder Einstandsumrechnung.</p>')+
   '<details><summary>Geparste Quellfelder</summary><dl>'+Object.entries(v).map(([k,value])=>'<dt>'+esc(k)+'</dt><dd>'+show(value)+'</dd>').join('')+'</dl></details>'+
   (row.issues.length?'<ul>'+row.issues.map(s=>'<li>'+esc(s)+'</li>').join('')+'</ul>':'')+'</div></details>';
 }).join('');
 const scope=api?coverage(preview.pagination):'<p class="small-help">Zeit laut Export; Kraken dokumentiert UTC. Keine lokale Zeitzonenannahme. Assetcodes und Walletbezeichnungen sind keine bestätigte Positionszuordnung.</p>';
 return '<div class="ledger-live-preview kraken-ledger-preview"><h3>'+(api?'Kraken Ledger API – lokale Vorschau':'Kraken Ledger erkannt – lokale Vorschau')+'</h3><p>'+esc(preview.reason)+'</p><p>'+preview.rows.length+' Ledgerzeilen · '+preview.groups.length+' dokumentlokale Referenzgruppen · '+Math.min(limit,preview.rows.length)+' angezeigt. Doppelte und ungeklärte Zeilen bleiben erhalten.</p>'+scope+rows+(preview.rows.length>limit?'<button type="button" id="krakenShowMore" class="btn outline">Weitere '+Math.min(50,preview.rows.length-limit)+' Zeilen anzeigen</button>':'')+'</div>';
}
