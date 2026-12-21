import {canOpenModal,configureModal,openModal} from './modal.js';
import {cosmosRewardProof,cosmosRewardPreview,cosmosRewardWallet} from './cosmos-reward-evidence.js';
import {parseLinkEvidence,partialLinkHistory,linkWallet} from './link-explorer-evidence.js';
import {setLoading} from './loading-ui.js';
import {createUnifiedBitcoinUI} from './unified-bitcoin-ui.js';
import {walletStreamMatches} from './historical-position-value.js';
import {createPurchaseEvidenceUI} from './purchase-evidence-ui.js';
import {calculateHistoryDays} from './wallet-history-calculation.js';
import {loadHistoryQuotes,valueHistoryRows,historyChartSeries,historyAssetKey} from './wallet-history-valuation.js';
import {drawInteractiveChart,attachChartInteractions} from './dashboard-ui.js';
import {fetchSolanaHistory} from './solana-history.js';
import {solanaRpcEndpoints} from './solana-rpc.js';
import {fetchBitcoinHistory} from './bitcoin-history.js';
import {fetchEthereumHistory} from './ethereum-history.js';
import {sourceDigest} from './import-identity.js';
import {acceptHistory,bitcoinHistoryScope,checkpointHistory,ethereumHistoryWalletScope,ethereumHistoryScopeChanged,historyPreview,invalidateHistory} from './wallet-history-state.js';
import {historyDays,rawQuantity} from './wallet-history-days.js';
import {replayWalletHistory} from './wallet-history-core.js';
import {specialChainHistory} from './special-chain-history.js';
import {createSpecialChainHistoryUI} from './special-chain-history-ui.js';
import {CHART_PERIODS,chartPeriodDays} from './chart-periods.js';
import {escapeHTML as esc,money} from './model.js';
const cache=new Map(); // raw provider pages only; not portfolio state or backups
const supported=p=>specialChainHistory(p)||cosmosRewardWallet(p)||p.wallet?.enabled&&(['btc','btc-hd','sol','spl'].includes(p.wallet.chain)||['evm','erc20'].includes(p.wallet.chain)&&Number(p.wallet.chainId||1)===1);
function ethereumScope(model,positionId){
 const p=model.positions.find(x=>x.id===positionId),w=p?.wallet;
 if(!w?.enabled||!['evm','erc20'].includes(w.chain)||Number(w.chainId||1)!==1)throw Error('cursor-scope-mismatch');
 const address=w.address.toLowerCase(),tokens=new Map();
 for(const x of model.positions){
  const token=x.wallet;
  if(!token?.enabled||token.chain!=='erc20'||Number(token.chainId||1)!==1||token.address.toLowerCase()!==address)continue;
  if(x.accountId!==p.accountId)continue;
  const contract=token.contract.toLowerCase(),decimals=Number(token.decimals);
  if(tokens.has(contract)&&tokens.get(contract).decimals!==decimals)throw Error('cursor-scope-mismatch');
  tokens.set(contract,{contract,decimals,balanceModel:'unknown'});
 }
 const scope={wallets:[{accountId:p.accountId,address}],tokens:[...tokens.values()].sort((a,b)=>a.contract.localeCompare(b.contract))};
 return {...scope,identity:JSON.stringify([p.id,w.chain,w.contract,scope])};
}
function encodeEthereumCheckpoint(revision,identity,checkpoint){
 const payload=JSON.stringify([revision,sourceDigest(identity),checkpoint]);
 return JSON.stringify([payload,sourceDigest(payload)]);
}
function decodeEthereumCheckpoint(raw,revision,identity){
 try{
  if(typeof raw!=='string'||raw.length>75000)throw Error();
  const [payload,digest]=JSON.parse(raw);
  if(typeof payload!=='string'||sourceDigest(payload)!==digest)throw Error();
  const [storedRevision,storedIdentity,checkpoint]=JSON.parse(payload);
  if(storedIdentity!==sourceDigest(identity))throw Error('cursor-scope-mismatch');
  if(storedRevision!==revision)throw Error('cursor-portfolio-changed');
  if(!checkpoint||checkpoint.schema!==1)throw Error();
  return checkpoint;
 }catch(e){
  if(['cursor-scope-mismatch','cursor-portfolio-changed'].includes(e.message))throw e;
  throw Error('invalid-cursor');
 }
}
const link=(chain,id)=>chain==='btc'?'https://blockstream.info/tx/'+encodeURIComponent(id):chain==='eth'?'https://etherscan.io/tx/'+encodeURIComponent(id):'https://solscan.io/tx/'+encodeURIComponent(id);
function issueLabel(code){
 const gap=/^eth-window-gap:(\d+):(\d+)(?::0x[a-f0-9]{64})?$/.exec(code);
 if(gap)return 'ETH · Block '+gap[1]+'–'+gap[2]+' noch nicht lückenlos auf direkte Bewegungen, Gebühren und Protokollauszahlungen geprüft. Erneut abrufen, um die Prüfung fortzusetzen. Keine Aussage über Nullbewegungen.';
 if(code==='history-anchor-conflict')return 'Der finalisierte ETH-Stand liegt zurück oder der bisherige Blockanker fehlt. Gespeicherte Historie bleibt erhalten.';
 if(code==='history-event-conflict')return 'Ein gespeichertes ETH- oder Token-Ereignis fehlt oder hat sich geändert. Historie bleibt erhalten.';
 if(code==='token-window-unavailable')return 'ERC-20-Logs konnten nicht vollständig geprüft werden.';
 if(code==='withdrawals-unavailable')return 'ETH-Protokollauszahlungen im aktuellen Blockfenster nicht prüfbar.';
 if(code==='withdrawal-conflict')return 'Widersprüchliche ETH-Protokollauszahlungen. Bitte erneut abrufen.';
 if(code==='native-window-conflict')return 'ETH-Blockdaten und direkte Bewegungen oder Gebühren widersprechen sich.';
 if(code==='trace-conflict')return 'Widersprüchliche interne ETH-Ausführungen für denselben Transaktionshash und Trace-Index. Die gespeicherte Historie bleibt erhalten.';
 if(code==='token-receipt-conflict')return 'ERC-20-Belege im Receipt und in der Transferliste widersprechen sich.';
 if(code==='token-window-conflict')return 'ERC-20-Logs und Explorer-Ereignisse widersprechen sich.';
 const recovery={'page-outside-finalized-range':'Die Explorer-Seite reicht über den gespeicherten finalisierten Blockstand hinaus.','http-422':'Der Explorer hat den Seitenzeiger abgelehnt.','cursor-portfolio-changed':'Der Portfolio-Datenstand des Abrufs hat sich geändert.','checkpoint-replaced':'Der Abrufstand wurde in einem anderen Tab geändert.','checkpoint-write-failed':'Der lokale Abrufstand konnte nicht gespeichert werden.','checkpoint-capacity':'Die Grenze für einen fortsetzbaren Abruf ist erreicht.','provider-cursor-format-changed':'Der Explorer hat einen nicht unterstützten Seitenzeiger geliefert.','invalid-cursor':'Der temporäre Abrufstand ist nicht mehr verwendbar.','nonadvancing-cursor':'Der Explorer wiederholt denselben Seitenzeiger.','cursor-provider-changed':'Bereits gelesene Explorer-Seiten haben sich verändert.','cursor-scope-mismatch':'Die Wallet-Zuordnung des Abrufstands passt nicht mehr.','page-limit':'Das Abrufbudget für diesen Schritt ist erreicht.','network':'Die Datenquelle ist vorübergehend nicht erreichbar.','timeout':'Die Datenquelle hat nicht rechtzeitig geantwortet.','aborted':'Der Abruf wurde abgebrochen.'};
 if(recovery[code])return recovery[code];
 const labels={'closed-token-accounts-may-be-missing':'Früher geschlossene Tokenkonten können fehlen.','token-account-open-close-unknown':'Eröffnung oder Schließung eines Tokenkontos ist nicht vollständig belegt.','unknown-token-owner':'Ein Tokenkonto kann keiner eigenen Wallet sicher zugeordnet werden.','token-program-or-extension-unknown':'Token-2022 oder unbekannte Erweiterungen: vollständiger Verlauf nicht belegt.','archive-gap':'Das Archiv liefert nicht alle früheren Transaktionen.','native-protocol-credits-uncovered':'Bestimmte ETH-Gutschriften, etwa Beacon-Auszahlungen, sind nicht vollständig abgedeckt.','missing-opening':'Ein belegter Anfangsbestand fehlt.','unsupported-token-model':'Für Rebase-, Staking- oder komplexe Token ist kein vollständiger Mengenverlauf belegt.','fee-allocation-unknown':'Die Gebühr einer gemeinsam finanzierten Transaktion lässt sich nicht eindeutig zuordnen.','sol-reconciliation-partial':'Solana-Bestand ist nicht vollständig abgeglichen.','reconciliation-mismatch':'Rekonstruierter und abgeglichener Blockchain-Bestand weichen ab.','history-count-mismatch':'Der Provider meldet mehr Transaktionen als im Verlauf vorliegen.','missing-prevout':'Angaben zu früheren Bitcoin-Ausgängen fehlen.'};
 return labels[code]??(/reorg|tip-changed|conflict/.test(code)?'Blockchain-Stand oder Quelldaten widersprüchlich. Neuer Abruf erforderlich.':code==='http-403'?'Datenquelle verweigert den Zugriff. Quelle und Konfiguration prüfen.':code==='http-429'?'Ratenlimit erreicht. Bitte später erneut versuchen.':'Ein erforderlicher Nachweis fehlt; der Bestand bleibt unbekannt oder teilweise belegt.');
}
export function createWalletHistoryUI({getModel,commit,commitBooking=commit,commitPrincipal,getRevision,assertCurrent,readEthereumCheckpoint,replaceEthereumCheckpoint}){
 let evidenceUI,unifiedUI,specialUI,linkPreviewBaseline=null,ethereumPreview=null;
 let ethereumPending=null,checkpointRead=null,legacyCheckpoint=null;
 const ethereumConflicts=new Set();
 const sessionFor=positionId=>model().walletHistory?.sessions.find(session=>session.id==='wallet-history:'+positionId);
 const conflictKey=positionId=>'foliolab-open-ethereum-reorg-'+sourceDigest(positionId);
 const sessionProof=session=>sourceDigest(JSON.stringify([session.walletScopeDigest,session.acceptedAt,
  session.streams.map(stream=>[stream.contract,stream.coverage.tipHash])]));
 function hasEthereumConflict(positionId){
  if(ethereumConflicts.has(positionId))return true;
  try{
   const session=sessionFor(positionId);
   return session?.chain==='eth'&&localStorage.getItem(conflictKey(positionId))===sessionProof(session);
  }catch{return false;}
 }
 function markEthereumConflict(positionId,confirmedReorg){
  ethereumConflicts.add(positionId);
  if(!confirmedReorg)return;
  try{
   const session=sessionFor(positionId);
   if(session?.chain==='eth')localStorage.setItem(conflictKey(positionId),sessionProof(session));
  }catch{} // The current tab still blocks the conflicted evidence.
 }
 let dialog,selected,preview=null,running=false,controller=null,limit=100,calculating=false,calculation=0,calculationController=null,restartNeeded=false;
 const id=()=> 'wallet-history:'+selected.id;
 const el=name=>dialog.querySelector('[data-history="'+name+'"]');
 const setStatus=text=>{el('status').textContent=text;setLoading(el('status'),running||calculating);};
 const model=()=>getModel();
 const source=(p=selected)=>chain(p)==='cosmos'?'archivierter Cosmos-Hub-Beleg':p.wallet.chain.startsWith('btc')?'blockstream.info':['sol','spl'].includes(p.wallet.chain)?new URL(model().settings.solanaRpc).hostname:'eth.blockscout.com';
 const chain=(p=selected)=>specialChainHistory(p)||(cosmosRewardWallet(p)?'cosmos':p.wallet.chain.startsWith('btc')?'btc':['sol','spl'].includes(p.wallet.chain)?'sol':'eth');
 const requestIdentity=wallet=>JSON.stringify([wallet,model().settings.solanaRpc]);
 function pendingPosition(positionId){
  const history=model().walletHistory,p=model().positions.find(position=>position.id===positionId);
  if(!history?.pending.length||!p?.wallet?.enabled||!supported(p))return null;
  const network=chain(p),key='wallet-history:'+positionId;
  if(network!=='btc'&&network!=='sol')return null;
  const matches=history.pending.filter(row=>row.id===key||row.walletKey===positionId);
  const [row]=matches;
  // The stored period/from filter only affects the dialog display, not the request.
  if(matches.length!==1||row.id!==key||row.walletKey!==positionId||row.chain!==network||
     !row.provider||row.scope!==sourceDigest(requestIdentity(p.wallet)))return null;
  try{
   if(network==='sol')solanaRpcEndpoints(model().settings.solanaRpc);
   if(row.provider!==source(p))return null;
  }catch{return null;}
  if(history.sessions.some(s=>s.id===key||s.walletKey===positionId||s.streams.some(stream=>walletStreamMatches(stream,p))))return null;
  return p;
 }
 function busy(value){running=value;const blocked=value||calculating||checkpointRead!==null;setLoading(el('status'),blocked);for(const field of dialog.querySelectorAll('select,input'))field.disabled=blocked;el('start').disabled=blocked;el('accept').disabled=blocked||!preview;el('discard').disabled=blocked;if(el('link-read'))el('link-read').disabled=blocked;el('cancel').disabled=!blocked;
  const entry=cache.get(id()),pending=model().walletHistory?.pending.some(p=>p.id===id()),eth=chain()==='eth';
  el('resume').hidden=chain()==='cosmos';
  el('resume').disabled=blocked||chain()==='cosmos'||(eth?!ethereumPending||Boolean(preview):!entry&&!pending);
  unifiedUI?.syncBusy();
  el('start').textContent=chain()==='cosmos'?'Reward-Beleg prüfen':eth&&(restartNeeded||ethereumPending||pending||stored())?'Neu abrufen':'Historie abrufen';
 }
 function cutoff(){const days=chartPeriodDays('wealth',el('period').value);return el('from').value||(days?new Date(Date.now()-(days-1)*864e5).toISOString().slice(0,10):'0000-01-01');}
 async function show(session,isPreview=false){
  const generation=++calculation;calculationController?.abort();calculationController=new AbortController();
  el('output').replaceChildren();if(!session){
   if(ethereumHistoryScopeChanged(sessionFor(selected.id),selected))
    el('output').textContent='Die gespeicherte Ethereum-Historie gehört zu einer anderen Wallet-Konfiguration. Historie neu abrufen und bestätigen.';
   calculating=false;busy(running);el('accept').hidden=true;return;
  }
  if(session.chain==='cosmos'){
   const proof=cosmosRewardProof(selected);
   const rewardRows=proof.rewards.map(([index,amount])=>'<dt>Ausgezahlter Staking-Reward'+
    (proof.rewards.length>1?' · Ereignis '+esc(index):'')+'</dt><dd>'+rawQuantity(amount,6)+' ATOM</dd>').join('');
   const summary=document.createElement('section');
   summary.innerHTML='<h3>'+(isPreview?'Reward-Vorschau':'Gespeicherte Historie')+'</h3>'+
    '<p>Cosmos Hub · Block '+Number(proof.height).toLocaleString('de-DE')+' · '+esc(proof.time)+'</p>'+
    '<dl><dt>Bankbestand vor dem Block</dt><dd>'+rawQuantity(proof.before,6)+' ATOM</dd>'+
    rewardRows+
    '<dt>Gebühr</dt><dd>−'+rawQuantity(proof.fee,6)+' ATOM</dd>'+
    '<dt>Tip</dt><dd>−'+rawQuantity(proof.tip,6)+' ATOM</dd>'+
    '<dt>Bankbestand nach dem Block</dt><dd>'+rawQuantity(proof.after,6)+' ATOM</dd></dl>'+
    '<a target="_blank" rel="noopener noreferrer" href="https://cosmos-rpc.polkachu.com/tx?hash=0x'+proof.txid+'">Öffentlicher Transaktionsbeleg</a>';
   el('output').append(summary);
   calculating=false;el('accept').hidden=!isPreview;busy(running);return true;
  }
  const replay=replayWalletHistory({events:session.events,streams:session.streams});
  calculating=true;busy(running);el('accept').hidden=true;el('output').textContent='Tagesbestände werden lokal berechnet …';
  let dayRows=[],calculationError='';
  try{dayRows=await calculateHistoryDays(session,{from:cutoff(),limit:6500},{signal:calculationController.signal});}
  catch(e){if(generation!==calculation)return false;if(e.name==='AbortError'){calculating=false;preview=null;busy(running);el('output').textContent='Berechnung abgebrochen. Gespeicherte Daten bleiben unverändert.';return false;}calculationError=e.message;}
  if(generation!==calculation)return;calculating=false;busy(running);
  const rows=valueHistoryRows(dayRows,session.quotes??[]);const events=replay.events.filter(e=>!e.timestamp||e.timestamp.slice(0,10)>=cutoff());
  const known=replay.balances.every(b=>b.coverage==='verified');
  el('output').innerHTML=(calculationError?'<p role="alert">'+esc(calculationError)+' Mengen und Werte wurden nicht als Null ergänzt.</p>':'')+'<h3>'+ (isPreview?'Vorschau – noch nicht übernommen':'Gespeicherte Historie')+'</h3><p>'+esc(known?'Bestände im belegten Umfang verifiziert.':'Teilweise / unbekannt: Bestände sind nicht vollständig belegt.')+'</p><p class="small-help">Stand: '+esc(session.acceptedAt)+' · '+esc(session.streams.map(s=>s.coverage.source).join(', '))+'</p>'+
   (session.issues.length?'<details><summary>Qualität und Lücken ('+session.issues.length+')</summary><ul>'+session.issues.map(i=>'<li title="'+esc(i)+'">'+esc(issueLabel(i))+'</li>').join('')+'</ul></details>':'')+
   '<details data-history="records"><summary>Bestand &amp; Transaktionen</summary><h4>Tagesbestände (UTC)</h4><p class="small-help">Tagesbestände im belegten Zeitraum; vor dem ersten und nach dem letzten Nachweis wird nicht extrapoliert. Unbelegte Bestände bleiben unbekannt. Ohne Kurs bleiben Mengen sichtbar. Die Tabelle zeigt bis zu 365 UTC-Tage; das Diagramm nutzt verfügbare belegte Tage bis zur Berechnungsgrenze; Ereignisse bleiben vollständig gespeichert.</p><div class="wallet-history-table"><table><thead><tr><th>Tag</th><th>Asset</th><th>Bestand</th><th>Qualität</th><th>EUR</th></tr></thead><tbody>'+rows.slice(-365).map(r=>'<tr><td>'+esc(r.date)+'</td><td>'+esc(r.contract||r.mint||r.assetId)+'</td><td>'+esc(rawQuantity(r.quantityBaseUnits,r.decimals))+'</td><td>'+esc(r.coverage)+'</td><td>'+esc(r.eurExact===null?(r.valueStatus==='missing quote'?'Kurs fehlt':'Unbekannt'):r.eurExact+' EUR (Schätzwert)')+'</td></tr>').join('')+'</tbody></table></div>'+(rows.length>365?'<p>Letzte 365 Asset-Tage angezeigt; Ereignisse bleiben vollständig gespeichert.</p>':'')+
   '<h4>Ereignisse ('+events.length+')</h4><ol class="wallet-history-events">'+events.slice(0,limit).map(e=>'<li><a target="_blank" rel="noopener noreferrer" href="'+esc(e.locator.kind==='withdrawal'?'https://etherscan.io/block/'+e.blockHeight:link(session.chain,e.txid))+'">'+esc(e.timestamp?.slice(0,10)||'Unbestätigt')+' · '+esc(e.locator.kind==='withdrawal'?'ETH-Protokollauszahlung #'+e.locator.index+' · Validator '+e.locator.subindex+' · Block '+e.blockHeight:e.type)+'</a><span>'+esc(rawQuantity(e.quantityBaseUnits,e.decimals))+'</span><small>'+esc(e.contract||e.mint||e.assetId)+' · '+esc(e.source||'Quelle unbekannt')+' · '+esc(e.coverage)+'</small></li>').join('')+'</ol>'+(events.length>limit?'<button type="button" class="btn outline" data-history="more">Weitere Ereignisse</button>':'')+'</details>';
  if(isPreview&&ethereumPreview?.range){
   const {from,to,rows}=ethereumPreview.range;
   const check=document.createElement('details');
   check.dataset.history='range-check';
   const title=document.createElement('summary');
   title.textContent='RPC-Abgleich · Block '+from+'–'+to+' · '+(!rows.length?'Archivnachweis fehlt':
    rows.some(r=>r.difference!=='0')?'Abweichung':'Nettobewegungen stimmen überein');
   check.append(title);
   for(const r of rows){
    const line=document.createElement('p');
    line.style.overflowWrap='anywhere';
    line.textContent=(r.contract?'ERC-20 '+r.contract+' (Rohwerte)':'ETH (Wei)')+
     ' · Anfang '+r.start+' · beobachtet '+r.delta+' · Ende '+r.end+' · Differenz '+r.difference;
    check.append(line);
   }
   check.append('Nur Vorschau für den Abrufzeitraum. Gegenläufige Lücken können sich ausgleichen. Kein vollständiger Export.');
   el('output').prepend(check);
  }
  if(isPreview&&ethereumPreview?.withdrawals){
   const w=ethereumPreview.withdrawals,note=document.createElement('p');
   note.dataset.history='withdrawals';
   note.textContent='ETH-Protokollauszahlungen · Block '+w.from+'–'+w.to+' · '+
    (w.status==='matched'?w.count+' für diese Adresse mit Blockscout abgeglichen.':'Abgleich nicht verfügbar.')+
    ' Frühere Blöcke sind nicht vollständig erfasst. Keine Zuordnung zu Kapital oder Ertrag.';
   el('output').prepend(note);
  }
  if(isPreview&&ethereumPreview?.nativeWindow){
   const w=ethereumPreview.nativeWindow;
   const note=document.createElement('p');
   note.dataset.history='native-window';
   note.textContent='Direkte ETH-Bewegungen · Block '+w.from+'–'+w.to+' · '+(w.status==='matched'?
    w.legs+' Bewegungen und '+w.fees+' eigene Gebühren ('+w.feesWei+' Wei) abgeglichen.':
    w.status==='empty'?'Keine direkten Bewegungen oder eigenen Gebühren.':'Blockabgleich nicht verfügbar.')+
    ' Interne Aufrufe und frühere Blöcke bleiben außerhalb dieses Abgleichs.';
   el('output').prepend(note);
  }
  if(isPreview&&ethereumPreview?.backfill){
   const step=ethereumPreview.backfill,note=document.createElement('p');
   note.dataset.history='eth-backfill';
   note.textContent='ETH-Nachprüfung · Block '+step.from+'–'+step.to+(step.checked?
    ' · direkte Bewegungen, Gebühren und Protokollauszahlungen abgeglichen.':' · Abgleich unvollständig.');
   el('output').prepend(note);
  }
  const gap=session.chain==='eth'&&session.issues.find(code=>code.startsWith('eth-window-gap:'));
  if(gap){
   const note=document.createElement('p');
   note.dataset.history='eth-gap';
   note.textContent=issueLabel(gap);
   el('output').prepend(note);
  }
  if(isPreview&&ethereumPreview?.tokenWindow){
   const w=ethereumPreview.tokenWindow;
   const note=document.createElement('p');
   note.dataset.history='token-window';
   note.textContent='ERC-20 · Block '+w.from+'–'+w.to+' · '+(w.status==='matched'?
    w.logs+' Transfer-Logs stimmen mit '+w.legs+' Bewegungen überein. Eigene Gebühren dieser Transaktionen: '+w.feesWei+' Wei.':
    w.status==='empty'?'Keine gemeinsamen Treffer.':'RPC-Logabgleich nicht verfügbar.')+
    ' Nur für geprüfte Contracts. Keine Aussage zur vollständigen ETH-Historie.';
   el('output').prepend(note);
  }
  const scoped=rows.filter(r=>walletStreamMatches(r,selected)),view=el('view').value;
  const values=scoped.map(r=>{const q=(session.quotes||[]).find(q=>q.date===r.date&&historyAssetKey(q)===historyAssetKey(r));const total=view==='balances'?(r.quantityBaseUnits===null?null:rawQuantity(r.quantityBaseUnits,r.decimals)):view==='price'?q?.priceExact??null:r.eurExact;return {...r,plotted:total};});
  const series=values.filter(r=>r.plotted!==null).map((r,i,a)=>({date:r.date,totalEURExact:r.plotted,detail:'UTC-Tagesende · '+r.coverage+' · '+(r.quoteSource||'Kursquelle siehe Nachweise'),breakBefore:i>0&&(Date.parse(r.date)-Date.parse(a[i-1].date)!==864e5||values.indexOf(r)!==values.indexOf(a[i-1])+1)}));
  const quotes=document.createElement('section');quotes.innerHTML='<h4>'+({eur:'Historischer Positionswert (€)',price:'Historischer Kurs (€)',balances:'Historischer Bestand'}[view]||'Historie')+'</h4><p class="small-help">Nur datierte EUR-Kurse und belegte Bestände. Schätzwerte sind keine Rendite, keine Portfolio-Bewertungen und kein Steuerergebnis. Fehlende Tage werden nicht verbunden.</p><label class="field"><span><input type="checkbox" data-history="bind-csv"> Vorhandene CSV-Kurse gehören genau zu diesem Asset bzw. dieser Contract-/Mint-Adresse.</span></label><button type="button" class="btn outline" data-history="quotes">EUR-Kurse laden</button><div data-history="eur-chart"></div>';
  el('output').prepend(quotes);quotes.hidden=view==='events';if(view==='events')el('output').querySelector('[data-history="records"]').open=true;
  if(series.length>=2){quotes.querySelector('[data-history="eur-chart"]').innerHTML=drawInteractiveChart(series,{money:view==='balances'?String:money,esc,dateLabel:d=>d,disjoint:true});quotes.querySelector('.chart-plot')?.setAttribute('aria-label','Historischer Wallet-Wert in EUR (Schätzung). Pfeiltasten zeigen Datenpunkte.');attachChartInteractions(quotes);}
  else quotes.querySelector('[data-history="eur-chart"]').textContent='Kein lückenlos belegtes EUR-Diagramm verfügbar. Einzelwerte stehen in der Tabelle.';
  quotes.querySelector('[data-history="quotes"]').onclick=async()=>{
   if(running)return;controller=new AbortController();const binding=quotes.querySelector('[data-history="bind-csv"]').checked;busy(true);setStatus('Datierte EUR-Kurse werden geprüft.');
   try{const loaded=await loadHistoryQuotes(session,selected,model(),{confirmLocal:binding,signal:controller.signal});if(controller.signal.aborted)throw Error('Kursvorschau abgebrochen.');preview={...session,quotes:loaded,acceptedAt:new Date().toISOString()};if(await show(preview,true))setStatus('EUR-Vorschau bereit. Erst Übernehmen speichert Kurse und Zuordnung.');else setStatus('Berechnung abgebrochen.');}catch(e){setStatus('EUR-Wert bleibt unbekannt: '+e.message);}finally{busy(false);}
  };
  el('output').querySelector('[data-history="more"]')?.addEventListener('click',()=>{limit+=100;show(session,isPreview);});
  el('accept').hidden=!isPreview;busy(running);return true;
 }
 function stored(){
  const session=sessionFor(selected.id);
  return specialChainHistory(selected)||hasEthereumConflict(selected.id)||ethereumHistoryScopeChanged(session,selected)?null:session;
 }
 async function pending(){const cached=cache.get(id()),scope=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(cached?.identity??JSON.stringify(selected.wallet))))).map(n=>n.toString(16).padStart(2,'0')).join('');await commit(checkpointHistory(model(),{id:id(),chain:chain(),walletKey:selected.id,provider:source(),filter:el('period').value+':'+el('from').value,tip:cached?.state?.tip?.hash??cached?.state?.tip?.blockhash??null,scope,status:'re-fetch-needed',updatedAt:new Date().toISOString()}));}
 async function readCheckpoint(){
  const raw=await readEthereumCheckpoint();
  if(raw!==undefined)return raw;
  return legacyCheckpoint?.model===model()?legacyCheckpoint.raw:null;
 }
 async function changeCheckpoint(revision,baseline,expected,next){
  if(revision===null){
   if(getRevision()!==null||model()!==baseline)throw Error('cursor-portfolio-changed');
   legacyCheckpoint=next===null?null:{model:baseline,raw:next};
  }else{
   try{await replaceEthereumCheckpoint(revision,expected,next);}
   catch(e){
    if(['cursor-portfolio-changed','checkpoint-replaced'].includes(e.message))throw e;
    throw Error('checkpoint-write-failed');
   }
  }
 }
 async function assertEthereumCurrent(revision,baseline){
  try{await assertCurrent();}catch{throw Error('cursor-portfolio-changed');}
  if(getRevision()!==revision||revision===null&&model()!==baseline)throw Error('cursor-portfolio-changed');
 }
 async function run(resume=false){
  if(specialChainHistory(selected)||running||calculating||checkpointRead!==null)return;
  linkPreviewBaseline=null;ethereumPreview=null;
  preview=null;restartNeeded=false;el('accept').hidden=true;controller=new AbortController();busy(true);setStatus('Historie wird abgerufen. Es werden keine Wallet-Signaturen angefordert.');
  const key=id(),p=selected,w=p.wallet,eth=chain()==='eth',baseline=model(),revision=getRevision();
  let raw=null;
  if(eth)el('output').replaceChildren();
  try{
   if(chain()==='cosmos'){
    preview=cosmosRewardPreview(model(),p.id,cosmosRewardProof(p).height);
    await show(preview,true);
    setStatus('Vorschau für einen belegten Block. Übernehmen speichert die belegten Ereignisse in dieser Wallet-Historie.');
    return;
   }
   let result,scope;
   if(eth){
    await assertEthereumCurrent(revision,baseline);
    scope=ethereumScope(model(),p.id);
    raw=await readCheckpoint();
    const checkpoint=resume?decodeEthereumCheckpoint(raw,revision,scope.identity):null;
    if(!resume&&raw!==null){await changeCheckpoint(revision,baseline,raw,null);raw=null;}
    ethereumPending=checkpoint;
    result=await fetchEthereumHistory({compareRange:true,previousSession:ethereumHistoryScopeChanged(sessionFor(p.id),p)?null:sessionFor(p.id),wallets:scope.wallets,tokens:scope.tokens,settings:model().settings,
     ...(el('one-page').checked?{maxPages:1}:{}),signal:controller.signal,checkpoint,
     onVerifiedPage:async progress=>{
      const next=encodeEthereumCheckpoint(revision,scope.identity,progress);
      await changeCheckpoint(revision,baseline,raw,next);
      raw=next;ethereumPending=progress;
      setStatus(progress.pages.reduce((n,pages)=>n+pages.length,0)+' Explorer-Seiten geprüft.');
     }});
    await assertEthereumCurrent(revision,baseline);
    if(ethereumScope(model(),p.id).identity!==scope.identity)throw Error('cursor-scope-mismatch');
    if(result.restartRequired){
     const section={transactions:'Transaktionen','token-transfers':'ERC-20','internal-transactions':'Interne Transfers',chain:'Blockchain-Abgleich'}[result.sourceSection]||'Blockchain-Abgleich';
     const code=result.issues[0];
     if(/reorg|tip-changed|conflict|cursor-provider-changed/.test(code)){
      const confirmedReorg=code==='reorg'||code==='tip-changed-restart-required';
      for(const position of model().positions.filter(candidate=>candidate.wallet?.enabled&&['evm','erc20'].includes(candidate.wallet.chain)&&Number(candidate.wallet.chainId||1)===1&&
       candidate.wallet.address.toLowerCase()===scope.wallets[0].address))markEthereumConflict(position.id,confirmedReorg);
     }
     if(raw!==null&&!['cursor-portfolio-changed','checkpoint-replaced','checkpoint-write-failed'].includes(result.issues[0]))
      await changeCheckpoint(revision,baseline,raw,null);
     ethereumPending=null;restartNeeded=true;
     await show(stored());
     setStatus('Quelle: Blockscout · '+section+' · '+(result.pagesRead||0)+' neue Seiten. '+result.issues.map(issueLabel).join(' ')+' Bitte neu abrufen.');return;
    }
   }else{
    const identity=requestIdentity(w);
    const remember=state=>{cache.set(key,{state,identity});if(cache.size>3)cache.delete(cache.keys().next().value);};
    const onCheckpoint=state=>{remember(state);const count=state.transactions?.length??state.jobs?.reduce((n,j)=>n+j.items.length,0)??0;setStatus(count+' Datensätze abgerufen; Blockchain-Stand wird geprüft.');};
    const entry=cache.get(key),compatible=entry?.identity===identity;
    if(resume&&!compatible)setStatus('Temporäre Daten fehlen oder Quelle geändert: sicherer erneuter Abruf.');
    if(chain()==='sol')result=await fetchSolanaHistory({wallets:[{address:w.address,accountId:p.accountId}],configured:model().settings.solanaRpc,signal:controller.signal,onCheckpoint,resume:resume&&compatible?entry.state:null});
    else result=await fetchBitcoinHistory({wallets:[{chain:w.chain,address:w.address,addressType:w.addressType,accountId:p.accountId}],signal:controller.signal,onCheckpoint,resume:resume&&compatible?entry.state:null});
    if(result.resume)remember(result.resume);
   }
   if(result.resume){
    if(!eth){
     await pending();
     if(result.issues?.some(x=>/reorg|tip-changed|conflict/.test(x))&&stored())await commit(invalidateHistory(model(),key,'observed-chain-conflict'));
    }
    await show(stored());
    const status=result.issues.includes('aborted')?'Abgebrochen.':'Abruf unvollständig. '+result.issues.map(issueLabel).join(' ');
    setStatus(status+(eth&&!ethereumPending?' Bitte neu abrufen.':' Fortsetzen ist möglich.'));return;
   }
   if(controller.signal.aborted)throw Error('Abruf abgebrochen.');
   if(eth)ethereumPreview={identity:scope.identity,revision,baseline,raw,backfill:result.backfill,nativeWindow:result.nativeWindow,withdrawals:result.withdrawals,range:result.range,tokenWindow:result.tokenWindow};
   const walletScopeDigest=eth?ethereumHistoryWalletScope(p):chain()==='btc'?bitcoinHistoryScope(w):undefined;
   preview=historyPreview(result,{id:key,chain:chain(),walletKey:p.id,walletScopeDigest});cache.delete(key);limit=100;if(await show(preview,true))setStatus('Vorschau bereit. Erst „Historie übernehmen“ speichert diese Daten dauerhaft.');else setStatus('Abgebrochen. Keine neue Historie gespeichert.');
  }catch(e){
   if(eth&&['cursor-scope-mismatch','cursor-portfolio-changed','invalid-cursor','checkpoint-replaced','checkpoint-write-failed'].includes(e.message)){
    restartNeeded=true;ethereumPending=null;
    await show(null);
    setStatus(issueLabel(e.message)+' Bitte neu abrufen.');
   }else setStatus('Keine Übernahme: '+String(e.message||e));
  }
  finally{busy(false);if(restartNeeded&&dialog.open)el('start').focus();}
 }
 async function choose(positionId){
  linkPreviewBaseline=null;ethereumPreview=null;ethereumPending=null;
  selected=model().positions.find(p=>p.id===positionId&&supported(p));preview=null;
  if(!selected)return;
  restartNeeded=hasEthereumConflict(positionId);limit=100;
  const eth=chain()==='eth';
  const read=eth?Symbol():null;
  checkpointRead=read;
  el('link-local').hidden=!linkWallet(selected);el('link-local').classList.toggle('hidden',!linkWallet(selected));el('link-file').value='';el('link-consent').checked=false;
  el('wallet').value=selected.id;
  const special=Boolean(specialChainHistory(selected));
  for(const field of ['view','period','from'])el(field).closest('label').hidden=special||chain()==='cosmos';
  el('range-help').hidden=special||chain()==='cosmos';el('page-budget').classList.toggle('hidden',!eth);
  for(const field of ['network-help','status','output','discard'])el(field).hidden=special;
  el('start').parentElement.hidden=special;
  specialUI.refresh(selected);
  evidenceUI?.refresh();unifiedUI?.refresh();show(stored());busy(false);
  if(special)return;
  const pending=model().walletHistory?.pending.some(p=>p.id===id());
  let action=restartNeeded?'Blockchain-Stand oder Quelldaten widersprüchlich. Bitte neu abrufen.':cache.has(id())||pending&&!eth?'Vorheriger Abruf kann fortgesetzt werden.':'Zum Starten Historie abrufen.';
  if(read){
   try{
    const baseline=model(),revision=getRevision();
    await assertEthereumCurrent(revision,baseline);
    if(checkpointRead!==read)return;
    const raw=await readCheckpoint();
    if(checkpointRead!==read)return;
    if(raw!==null){
     ethereumPending=decodeEthereumCheckpoint(raw,revision,ethereumScope(model(),positionId).identity);
     action='Vorheriger Abruf kann nach erneuter Quellenprüfung fortgesetzt werden.';
    }else if(revision===null)action+=' Nach einem Neustart die Historie neu abrufen.';
   }catch(e){
    if(checkpointRead!==read)return;
    restartNeeded=true;action=issueLabel(e.message)+' Bitte neu abrufen.';
   }
   checkpointRead=null;busy(false);
  }
  setStatus('Quelle: '+source()+'. '+action);
 }
 function mount(){
  dialog=document.createElement('dialog');dialog.className='app-dialog wallet-history-dialog';dialog.id='walletHistoryDialog';dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-labelledby','walletHistoryTitle');
  dialog.innerHTML='<div class="dialog-head"><h2 id="walletHistoryTitle" tabindex="-1">Wallet-Historie</h2><button type="button" class="icon-close" data-history="close" data-dialog-close aria-label="Schließen">×</button></div><div class="wallet-history-body dialog-body"><p data-history="network-help">Öffentliche Blockchain-Daten werden beim Indexer abgefragt. Ein xpub legt zusammengehörige Adressen offen. Keine Seeds, privaten Schlüssel oder Signaturen eingeben. Eigene Transfers sind keine Einzahlungen. Solana-Archive können Lücken enthalten; einen optionalen Archiv-RPC oder Helius-Zugang kannst du unter Mehr → Datenquellen hinterlegen. Keine Pflichtregistrierung.</p><div class="wallet-history-controls"><label class="field"><span>Wallet</span><select data-history="wallet"></select></label><label class="field"><span>Ansicht</span><select data-history="view"><option value="eur">Wert (€)</option><option value="price">Kurs</option><option value="balances">Bestand</option><option value="events">Transaktionen</option></select></label><label class="field"><span>Anzeigezeitraum</span><select data-history="period">'+CHART_PERIODS.wealth.map(p=>'<option value="'+p.value+'"'+(p.value==='all'?' selected':'')+'>'+p.label+'</option>').join('')+'</select></label><label class="field"><span>Optional anzeigen ab</span><input data-history="from" type="date"></label></div><p class="small-help" data-history="range-help">Für belegte Anfangsbestände kann der Abruf den Gesamtverlauf benötigen. Die Auswahl begrenzt die Anzeige.</p><div class="wallet-history-controls"><button class="btn primary" type="button" data-history="start">Historie abrufen</button><button class="btn outline" type="button" data-history="resume">Fortsetzen</button><button class="btn light" type="button" data-history="cancel" disabled>Abruf abbrechen</button></div><p role="status" aria-live="polite" data-history="status"></p><section data-history="output" aria-label="Historienvorschau"></section></div><div class="dialog-footer"><button type="button" class="btn light" data-dialog-close>Schließen</button><button type="button" class="btn outline" data-history="discard">Vorschau verwerfen</button><button type="button" class="btn primary" data-history="accept" hidden>Historie übernehmen</button></div>';
  const local=document.createElement('details');local.dataset.history='link-local';local.innerHTML='<summary>Lokalen LINK-Einzelbeleg prüfen</summary><p class="small-help">Belegt genau einen LINK-Eingang auf Ethereum. Der Gesamtverlauf und Anfangsbestand bleiben unbekannt; dein Walletbestand wird nicht verändert. Die Prüfung vertraut den gespeicherten Blockscout- und Beacon-Antworten, ohne neue Netzabfrage. LINK-Contract und 18 Dezimalstellen sind fest begrenzt; keine historische Saldenprüfung.</p><label class="field"><span>Lokales LINK-Belegpaket (JSON, höchstens 1 MB)</span><input data-history="link-file" type="file" accept=".json,application/json"></label><label class="field"><span><input data-history="link-consent" type="checkbox"> Dieses lokale Belegpaket ausdrücklich für die ausgewählte eigene LINK-Wallet prüfen.</span></label><button data-history="link-read" class="btn outline" type="button">Teilhistory prüfen</button>';
  const budget=document.createElement('label');budget.dataset.history='page-budget';budget.className='checkbox-line hidden';
  budget.innerHTML='<input type="checkbox" data-history="one-page"> Nach einer neuen Explorer-Seite pausieren';
  el('start').parentElement.before(budget);
  const specialHost=document.createElement('section');
  el('status').before(local,specialHost);
  specialUI=createSpecialChainHistoryUI(specialHost,{getPosition:()=>model().positions.find(p=>p.id===selected?.id),getModel,getRevision,commitPrincipal});
  document.body.append(dialog);
  const invalidateLocal=()=>{preview=null;linkPreviewBaseline=null;show(stored());setStatus('Lokale Belegauswahl geändert. Erneut prüfen.');};
  el('link-file').onchange=invalidateLocal;el('link-consent').onchange=invalidateLocal;
  el('link-read').onclick=async()=>{if(running||calculating)return;const baseline=JSON.stringify(model()),positionId=selected.id,file=el('link-file').files[0];preview=null;linkPreviewBaseline=null;ethereumPreview=null;
   try{controller=new AbortController();if(!el('link-consent').checked||!file||file.size>1000000)throw Error('Lokales Belegpaket auswählen und dessen Prüfung bestätigen.');busy(true);const text=await file.text();if(controller.signal.aborted||!dialog.open||selected.id!==positionId||baseline!==JSON.stringify(model())||el('link-file').files[0]!==file||!el('link-consent').checked)throw Error('Auswahl oder Datenstand geändert.');preview=partialLinkHistory(model(),positionId,parseLinkEvidence(text));linkPreviewBaseline=baseline;if(!await show(preview,true))throw Error('Prüfung abgebrochen.');setStatus('Einzelner finalisierter LINK-Eingang geprüft. Gesamtverlauf und Anfangsbestand unbekannt. Erst Historie übernehmen speichert den Teilbeleg; keine Bestandsbuchung.');}
   catch(e){preview=null;linkPreviewBaseline=null;setStatus('Keine Übernahme: '+e.message);}finally{busy(false);}};
  const evidenceHost=document.createElement('section');dialog.querySelector('.wallet-history-body').append(evidenceHost);
  evidenceUI=createPurchaseEvidenceUI({host:evidenceHost,getModel:model,getContext:()=>({session:stored(),accountId:selected?.accountId,bitcoin:selected?.wallet.chain.startsWith('btc')}),commit,isBusy:()=>running||calculating});
  const unifiedHost=document.createElement('section');dialog.querySelector('.wallet-history-body').append(unifiedHost);
  unifiedUI=createUnifiedBitcoinUI({host:unifiedHost,getModel:model,getContext:()=>({positionId:selected?.id,bitcoin:selected?.wallet.chain.startsWith('btc')}),commit:commitBooking,isBusy:()=>running||calculating,onBusy:value=>busy(value)});
  configureModal(dialog,{
   beforeClose:()=>{
    if(specialUI.isSaving())return false;
    if(running){controller?.abort();calculationController?.abort();return false;}
    // An unfinished checkpoint read must not update a later dialog opening.
    checkpointRead=null;
    calculationController?.abort();++calculation;calculating=false;preview=null;specialUI.reset();
   },
   focusFallback:()=>[...document.querySelectorAll('[data-action="wallet-history"]')].find(button=>button.dataset.id===selected?.id)
  });
  el('wallet').onchange=()=>choose(el('wallet').value);for(const field of ['period','from','view'])el(field).onchange=()=>show(preview||stored(),Boolean(preview));
  el('start').onclick=()=>run(false);el('resume').onclick=()=>run(true);el('cancel').onclick=()=>{controller?.abort();calculationController?.abort();};
  el('discard').onclick=async()=>{
   if(running||calculating||checkpointRead!==null)return;
   busy(true);
   try{
    if(chain()==='eth'&&ethereumPending){
     const baseline=model(),revision=getRevision(),raw=await readCheckpoint();
     if(raw!==null){
      decodeEthereumCheckpoint(raw,revision,ethereumScope(baseline,selected.id).identity);
      await changeCheckpoint(revision,baseline,raw,null);
     }
     ethereumPending=null;
    }
    preview=null;linkPreviewBaseline=null;ethereumPreview=null;
    await show(stored());setStatus('Vorschau verworfen. Gespeicherte Historie bleibt unverändert.');
   }catch(e){setStatus(issueLabel(e.message)+' Bitte neu abrufen.');}
   finally{busy(false);}
  };
  el('accept').onclick=async()=>{
   if(!preview||running||calculating)return;
   busy(true);
   try{
    const current=model();
    if(linkPreviewBaseline!==null&&linkPreviewBaseline!==JSON.stringify(current))throw Error('Datenstand geändert. Lokalen LINK-Beleg erneut prüfen.');
    if(ethereumPreview){
     const {revision,baseline,identity}=ethereumPreview;
     await assertEthereumCurrent(revision,baseline);
     if(ethereumScope(model(),selected.id).identity!==identity)throw Error('cursor-scope-mismatch');
    }
    const draft=acceptHistory(current,preview);if(draft!==current)await commit(draft);
    if(ethereumPreview){
     ethereumConflicts.delete(selected.id);ethereumPending=null;
     // The replaced session no longer matches the local reorg marker. A new
     // financial revision also invalidates the previous scanner record.
     try{await changeCheckpoint(getRevision(),model(),ethereumPreview.raw,null);}catch{}
    }
    linkPreviewBaseline=null;ethereumPreview=null;preview=null;
    await show(stored());evidenceUI.refresh();unifiedUI.refresh();setStatus('Historie dauerhaft gespeichert. Finanzbuchungen und Bewertungen bleiben unverändert.');
   }catch(e){
    if(['cursor-scope-mismatch','cursor-portfolio-changed'].includes(e.message)){preview=null;ethereumPreview=null;ethereumPending=null;restartNeeded=true;await show(null);}
    setStatus('Nicht gespeichert: '+(e.message.startsWith('cursor-')?issueLabel(e.message)+' Bitte neu abrufen.':e.message));
   }finally{busy(false);}
  };
 }
 return {hasEthereumConflict,pendingPosition,openPurchaseEvidence(target,button){
 this.open(target.positionId,button);
 if(dialog.open)evidenceUI.reveal(target.receiptId);
 },open(positionId,button,scope){if(!dialog)mount();if(!canOpenModal(dialog))return;el('wallet').innerHTML=model().positions.filter(p=>supported(p)&&(!scope||scope.includes(p.id))).map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+'</option>').join('');choose(positionId);if(!selected)return;openModal(dialog,button);},openBitcoinDocuments(documents,button){const wallets=model().positions.filter(p=>p.wallet?.enabled&&p.wallet.chain.startsWith('btc'));if(wallets.length!==1)throw Error('Genau eine Bitcoin-Wallet erforderlich. Bitte Wallet-Zuordnung zuerst klären.');this.open(wallets[0].id,button);if(dialog.open)unifiedUI.loadDocuments(documents);}};
}
