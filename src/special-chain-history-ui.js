import {parseUnambiguousJSON} from './strict-json.js';
import {savedSonicPrincipalBookings} from './sonic-principal-journal.js';
import {linkedDetailAnchor} from './section-views.js';
import {closeModal} from './modal.js';
import {escapeHTML as esc} from './model.js';
import {rawQuantity} from './wallet-history-days.js';
import {previewSpecialChainHistory, specialChainHistory} from './special-chain-history.js';

const MAX_BYTES = 1_000_000;
const identity = position => JSON.stringify([position?.id, position?.accountId, position?.wallet]);

const openReasons = {
  'balance-conflict': 'Die Saldenbelege beider Chains sind unvollständig oder widersprüchlich.',
  'unsupported-package': 'Dieses JSON-Belegpaket passt nicht zu diesem Netzwerk oder Format.',
  'wallet-mismatch': 'Adresse oder Validator stimmt nicht mit der ausgewählten Wallet überein.',
  'missing-counterpart': 'Der zugehörige Export- oder Importbeleg fehlt.',
  'outpoint-mismatch': 'Der Import referenziert eine andere Atomic-Ausgabe.',
  'conflicting-observations': 'Mehrere Beobachtungen widersprechen einander.',
  'unmatched-anchor': 'Ein passender finaler Blockanker fehlt.',
  'missing-sonic-receipt': 'Der bestätigte Antrags- oder Auszahlungsbeleg fehlt.',
  'unproven-fee': 'Die für diesen Prüfumfang erforderliche Gebühr oder der Gaszahler ist nicht belegt.'
};

const amount = (quantity, decimals, unit) => esc(rawQuantity(quantity, decimals)) + ' ' + unit;

function avalanchePreview({transfer, pAddress, blocks, balancesMatched, delegation}) {
  if(delegation){
    const {txid,outputs,principalAtomic,reward,blockHeight}=delegation;
    return '<h3>P-Chain · Rückgabe der Delegation</h3><p>Deklarierte P-Adresse <code>'+esc(pAddress)+'</code></p>'+
      '<p>Delegation <code>'+esc(txid)+'</code></p><p>Kapital · '+amount(principalAtomic,9,'AVAX')+
      ' · beobachtet an Block '+esc(blockHeight)+'</p><ul>'+outputs.map(o=>
        '<li>Ausgabe '+o.outputIndex+' · '+amount(o.amountAtomic,9,'AVAX')+'</li>').join('')+'</ul>'+
      (reward?'<p>Separater Reward-Ausgang '+reward.outputIndex+' · '+amount(reward.amountAtomic,9,'AVAX')+
        ' · Empfängerrolle offen.</p>':'<p>Reward offen. Kein separater Nachweis.</p>')+
      (delegation.current?'<p>Aktueller UTXO-Stand. Der historische Auszahlungsblock und bereits ausgegebene Ausgänge bleiben offen.</p>':'')+
      '<p>Nur lokaler Belegvergleich. Eigentum, Verbindung zur C-Adresse, Gebühren und Kostenbasis folgen nicht aus dem UTXO-Vergleich.</p>';
  }
  const direction = transfer.direction === 'C-to-P' ? 'C-Chain → P-Chain' : 'P-Chain → C-Chain';
  return '<h3>Atomic-Transfer · interne Umbuchung</h3><p>' + direction +
    ' · ' + amount(transfer.amountAtomic, 9, 'AVAX') + '</p>' +
    '<dl><dt>Deklarierte P-Chain-Adresse</dt><dd><code>' + esc(pAddress) + '</code></dd>' +
    '<dt>Export · Block ' + esc(blocks[0]) + '</dt><dd><code>' + esc(transfer.transactionId) +
    '</code> · Ausgabe ' + esc(transfer.outputIndex) + ' · Gebühr ' + amount(transfer.exportFeeAtomic, 9, 'AVAX') + '</dd>' +
    '<dt>Import · Block ' + esc(blocks[1]) + '</dt><dd><code>' + esc(transfer.importTxid) +
    '</code> · Gebühr ' + amount(transfer.importFeeAtomic, 9, 'AVAX') + '</dd></dl>' +
    (balancesMatched ? '<p>Beide Endsalden stimmen rechnerisch mit den Belegen überein. Herkunft separat prüfen.</p>' :
      '<p>Endsalden beider Chains ungeprüft.</p>') +
    '<p class="small-help">Gesamtverlauf lückenhaft. Staking-Ausstieg, Teilrückzahlung und Ertrag bleiben offen.</p>';
}

function sonicPreview({locator, withdrawalTxid, payment, block, gaps, pending, balances, receiptFees}) {
  const states = '<h4>Bestand am Block ' + esc(block) + '</h4><dl>' +
    '<dt>Aktiv bei Validator ' + esc(locator.validatorId) + '</dt><dd>' + amount(balances.active,18,'S') + '</dd>' +
    '<dt>Im Antrag ' + esc(locator.requestId) + ' gebunden (Unbonding)</dt><dd>' + amount(balances.pending,18,'S') + '</dd>' +
    '<dt>Frei verfügbar</dt><dd>' + amount(balances.free,18,'S') + '</dd>' +
    '<dt>Ausstehende Rewards beim Validator</dt><dd>' + (balances.rewards===null?'Offen':amount(balances.rewards,18,'S')) + '</dd>' +
    receiptFees.map((fee,i)=>'<dt>Gas · ' + (i?'Auszahlung':'Antrag') + (fee.payer==='owner'?' · selbst bezahlt':' · fremd bezahlt') +
      '</dt><dd>' + amount(fee.quantityBaseUnits,18,'S') + '</dd>').join('') + '</dl>';
  if(pending) return '<h3>SFC-Antrag · ' + (pending==='waiting'?'Wartefrist läuft':'fällig, noch nicht ausgezahlt') +
    '</h3><p><code>' + esc(locator.birth.txid) + '</code></p>' + states +
    '<p>Keine Auszahlung belegt. Die gebundene Menge bleibt im bisherigen Journalbestand enthalten. ' +
    'Nur der Antrag und der angezeigte Block sind geprüft. Die Zwischenzeit bleibt offen.</p>';
  const retained = String(BigInt(payment.paidBaseUnits) - BigInt(payment.redelegatedBaseUnits));
  return '<h3>SFC-Auszahlung · interne Umbuchung</h3>' +
    '<p>Antrag ' + esc(locator.requestId) + ' · Validator ' + esc(locator.validatorId) + '</p>' +
    '<dl><dt>Antrag · Log ' + esc(locator.birth.logIndex) + '</dt><dd><code>' + esc(locator.birth.txid) + '</code></dd>' +
    '<dt>Auszahlung · Block ' + esc(block) + '</dt><dd><code>' + esc(withdrawalTxid) + '</code></dd>' +
    '<dt>Vom offenen in den freien Bestand ausgezahlt</dt><dd>' + amount(payment.paidBaseUnits, 18, 'S') + '</dd>' +
    '<dt>Im selben Vorgang erneut delegiert</dt><dd>' + amount(payment.redelegatedBaseUnits, 18, 'S') + '</dd>' +
    '<dt>Aus dieser Auszahlung frei verblieben</dt><dd>' + amount(retained, 18, 'S') + '</dd>' +
    '<dt>Abzug (Penalty)</dt><dd>' + amount(payment.penaltyBaseUnits, 18, 'S') + '</dd></dl>' +
    states + '<p class="small-help">Für diesen Vorgang ist kein externer Zufluss ausgewiesen.</p>' +
    '<details><summary>Datenlücken</summary><ul>' + gaps.map(({fromBlock, toBlock}) =>
      '<li>Unbelegt: ' + (fromBlock === null ? 'bis Block ' + esc(toBlock) :
        toBlock === null ? 'ab Block ' + esc(fromBlock) : 'Block ' + esc(fromBlock) + ' bis ' + esc(toBlock)) + '</li>'
    ).join('') + '</ul></details>';
}

export function createSpecialChainHistoryUI(host, {getPosition,getModel,getRevision,commitPrincipal}) {
  host.innerHTML = '<div data-saved-principal></div><p class="small-help" data-special-scope></p>' +
    '<p class="small-help">FolioLab vergleicht die Angaben im Paket lokal. Die Herkunft und Kanonizität der Archivantworten müssen separat geprüft werden. Die Vorschau gilt nur für dieses Fenster.</p>' +
    '<label class="field"><span>Lokales Belegpaket (JSON, höchstens 1 MB)</span>' +
    '<input type="file" accept=".json,application/json"></label>' +
    '<p role="status" aria-live="polite"></p><div data-special-result></div><div data-principal-preview></div>';
  const fileInput = host.querySelector('input');
  const status = host.querySelector('[role="status"]');
  const output = host.querySelector('[data-special-result]');
  const principal = host.querySelector('[data-principal-preview]');
  let generation = 0, saving = false;
  function refreshSaved(position) {
    const saved = savedSonicPrincipalBookings(getModel(),position);
    host.querySelector('[data-saved-principal]').innerHTML = saved?.rows.length ?
      '<h3>Sonic-Rückzahlungen im Journal</h3><p>Repräsentierte Position · ' + esc(saved.name) + '</p><ul>' +
      saved.rows.map(({booking,archived})=>'<li>' + linkedDetailAnchor('booking',booking.id,
        booking.date + ' · ' + booking.quantityExact + ' S' + (archived?' · archiviert':'')) + '</li>').join('') + '</ul>' : '';
  }
  host.addEventListener('click',event=>{
    const link = event.target.closest('[data-saved-principal] [data-linked-detail]');
    if (!link || event.button!==0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (!closeModal(host.closest('dialog'),{restoreFocus:false})) event.preventDefault();
  });
  function reset() {
    generation++;
    fileInput.value = '';
    status.textContent = '';
    output.replaceChildren();
    principal.replaceChildren();
  }
  fileInput.onchange = async () => {
    const file = fileInput.files[0];
    reset();
    if (!file) return;
    const position = getPosition();
    const current = generation;
    status.textContent = 'Belege werden lokal geprüft …';
    try {
      if (file.size > MAX_BYTES) throw Error('size');
      const packet = parseUnambiguousJSON(await file.text(),()=>Error('ambiguous'));
      const result = await previewSpecialChainHistory(position, packet);
      if (current !== generation) return;
      if (identity(getPosition()) !== identity(position)) {
        status.textContent = 'Offen. Die Wallet-Zuordnung hat sich geändert. Bitte erneut prüfen.';
        return;
      }
      if (result.status === 'matched') {
        output.innerHTML = result.kind === 'sonic' ? sonicPreview(result) : avalanchePreview(result);
        status.textContent = 'Teilbeleg abgeglichen.';
        if (packet.principal && (result.payment || result.delegation)) await showPrincipal(packet,result,position,current);
        else if(result.delegation)principal.textContent='Keine Buchung. Der unabhängige Erstellungsnachweis der P-Chain-Ausgänge fehlt.';
      } else {
        status.textContent = 'Offen. ' + (result.detail ?? openReasons[result.status] ?? 'Der zusammengehörige Nachweis fehlt oder ist widersprüchlich.');
      }
    } catch (error) {
      if (current === generation) {
        status.textContent = error.message === 'size' ? 'Offen. Die Datei ist größer als 1 MB.' : 'Offen. Das JSON-Belegpaket konnte nicht geprüft werden.';
      }
    }
  };
  async function showPrincipal(packet,result,position,current) {
    try {
      const avax=result.kind==='avalanche',symbol=avax?'AVAX':'S';
      const api=avax?await import('./avax-principal-journal.js'):await import('./sonic-principal-journal.js');
      if (generation !== current) return;
      if (identity(getPosition()) !== identity(position)) throw Error('Wallet-Zuordnung geändert. Bitte erneut prüfen.');
      const revision = getRevision(), baseline = getModel();
      if (revision === null || revision === undefined) throw Error('Buchungsübernahme benötigt den aktiven IndexedDB-Speicher.');
      const plan = avax?await api.previewAvaxPrincipal(baseline,position,packet):
        api.previewSonicPrincipal(baseline,position,packet,result);
      if (generation !== current) return;
      if (plan.status === 'already') {
        principal.textContent = avax?'Diese AVAX-Rückgabe ist bereits gebucht.':'Diese Sonic-Auszahlung ist bereits gebucht.';
        return;
      }
      const residual=avax?plan.proof.residual:plan.residual;
      principal.innerHTML = '<h3>Journalvorschau</h3>' + (plan.fundingLots?'<p>Teilrückzahlung · FIFO-Anteile aus der Delegation</p>':'') + '<p>' + esc(plan.date) + ' · ' + esc(plan.from) + ' → ' + esc(plan.to) +
        ' · ' + esc(plan.quantity) + ' '+symbol+'</p>' + plan.lots.map(lot=>
          '<p>Kauf-Lot vom ' + esc(lot.date) + ' · ' + esc(lot.quantityExact) + ' '+symbol+' · Kostenbasis ' +
          esc(lot.costBasisExact) + ' EUR</p>').join('') + '<p>Auszahlungskurs offen.</p>' +
        (residual?'<p>Bereits frei aus demselben Kauf vom '+esc(residual.date)+' · '+
          esc(residual.quantityExact)+' '+symbol+' · Kostenbasis '+esc(residual.costBasisExact)+' EUR. Dieser Rest wird nicht erneut gutgeschrieben.</p>':'') +
        (avax?'<p>Nur P-Chain-Kapital. Rewards und C-Chain-Bestand bleiben unverändert.</p>':'') +
        (plan.chain?.range ? '<p>Die Belege für ' + plan.chain.range.blocks.length + ' Zwischenblöcke werden im Journal gespeichert.</p>' : '') +
        '<label class="field"><span><input type="checkbox"> Ich habe Herkunft, Kanonizität und Zuordnung der Archivbelege geprüft.' +
        (avax?' Beide P-Chain-Positionen gehören mir. Den Erstellungsblock der Kapitalausgänge habe ich unabhängig vom UTXO-Stand geprüft.':'') +
        (plan.chain?.range ? ' Blockdaten und vollständige Receipts samt Archivsalden habe ich unabhängig voneinander erhoben.' : '') +
        '</span></label>' +
        '<button class="btn primary" type="button" disabled>Principal-Rückzahlung übernehmen</button>';
      const confirmation = principal.querySelector('input'), button = principal.querySelector('button');
      confirmation.onchange = () => {button.disabled = !confirmation.checked || saving;};
      button.onclick = async () => {
        if (!confirmation.checked || saving || generation !== current) return;
        const wallet = host.closest('dialog').querySelector('[data-history="wallet"]');
        saving = true;button.disabled = true;confirmation.disabled = true;fileInput.disabled = true;wallet.disabled = true;
        try {
          if (getModel() !== baseline || getRevision() !== revision) throw Error('Datenstand geändert. Bitte erneut prüfen.');
          let draft;
          if(avax){
            draft=await api.stageAvaxPrincipal(baseline,getPosition(),packet,plan);
            if(current!==generation||identity(getPosition())!==identity(position))throw Error('Wallet-Zuordnung geändert.');
          }else{
            const checked = api.previewSonicPrincipal(baseline,getPosition(),packet,result);
            if (JSON.stringify(checked) !== JSON.stringify(plan)) throw Error('Belegzuordnung geändert. Bitte erneut prüfen.');
            draft = api.stageSonicPrincipal(baseline,checked);
          }
          await commitPrincipal(draft,baseline,revision);
          principal.textContent = 'Principal-Rückzahlung als interner Transfer gebucht.';
          refreshSaved(getPosition());
        } catch(error) {
          principal.textContent = 'Buchung offen. ' + error.message;
        } finally {
          saving = false;fileInput.disabled = false;wallet.disabled = false;
        }
      };
    } catch(error) {
      if (generation === current) principal.textContent = 'Buchung offen. ' + error.message;
    }
  }
  return {
    reset,
    isSaving:()=>saving,
    refresh(position) {
      reset();
      refreshSaved(position);
      const kind = specialChainHistory(position);
      host.hidden = !kind;
      host.querySelector('[data-special-scope]').textContent = kind === 'sonic' ?
        'Prüft einen Sonic-SFC-Auszahlungsantrag mit Archivzuständen, Receipt, Werttrace und getrennten Endsalden.' :
        'Prüft einen AVAX-Atomic-Transfer zwischen C- und P-Chain oder die Rückgabe einer P-Chain-Delegation anhand ihrer Ausgänge.';
    }
  };
}
