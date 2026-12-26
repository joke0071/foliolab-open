import {exact} from './decimal.js';
import {allocationCentsEUR, allocationPlanBasis, allocationPlanReport, parseAllocationCents,
  simulateAllocation, validateAllocationPlan} from './allocation-plan.js';
import {simulateEtfAllocation} from './etf-allocation.js';
import {escapeHTML as esc} from './model.js';

const eur = new Intl.NumberFormat('de-AT', {style: 'currency', currency: 'EUR'});
const signedEUR = new Intl.NumberFormat('de-AT', {style: 'currency', currency: 'EUR', signDisplay: 'exceptZero'});
const percentage = new Intl.NumberFormat('de-AT', {maximumFractionDigits: 2});
const signed = new Intl.NumberFormat('de-AT', {maximumFractionDigits: 2, signDisplay: 'exceptZero'});
const share = value => value === null ? '–' : percentage.format(value) + ' %';
const amount = value => value === null ? '–' : eur.format(value);
function deviation(value, formatter, suffix, minimum) {
  if (value === null) return '–';
  if (+value !== 0 && Math.abs(+value) < minimum) return (+value < 0 ? '−' : '+') + '< ' + formatter.format(minimum).replace(/^\+/, '') + suffix;
  return formatter.format(value) + suffix;
}
const metrics = values => '<dl class="allocation-plan-metrics">' + values.map(([label, value]) =>
  '<div><dt>' + esc(label) + '</dt><dd>' + esc(value) + '</dd></div>').join('') + '</dl>';
const item = (row, values) => '<li data-target-id="' + esc(row.id) + '"><strong>' + esc(row.name) + '</strong>' +
  metrics(values) + '</li>';
const list = rows => '<ul class="allocation-plan-rows">' + rows.join('') + '</ul>';

const protection = 'Das geschützte Datenformat bleibt auch nach dem Entfernen des ETF-Plans aktiv. Ältere App-Versionen können diese Daten und neue Backups nicht lesen oder überschreiben.';
export function etfRestoreHint(current, imported) {
  if (current.etfPlans?.size && !imported.etfPlans) {
    throw Error('Entferne zuerst ausdrücklich den separaten ETF-Plan unter „Positionen“, um ein älteres Backup wiederherzustellen.');
  }
  return (imported.etfPlans?.size ? ' Der ETF-Plan aus dem Backup wird übernommen.' : ' Danach ist kein separater ETF-Plan gespeichert.') +
    ' ' + protection;
}

export function bindAllocationPlan(root, {getModel, types, canSave, commit, getETFPlan, getRevision, commitETF}) {
  const node = id => root.querySelector('#' + id);
  const edit = node('editAllocationPlan'), editor = node('allocationPlanEditor');
  const error = node('allocationPlanError'), weights = node('allocationTargetWeights');
  const allocation = node('allocationPlanReport'), status = node('allocationPlanStatus');
  const kind = editor.elements.namedItem('kind'), account = editor.elements.namedItem('accountId');
  const target = editor.elements.namedItem('target'), add = node('addAllocationTarget');
  const remove = node('deleteAllocationPlan');
  const openSimulation = node('openAllocationSimulation'), simulation = node('allocationSimulation');
  const budget = node('allocationMonthlyBudget'), simulationStatus = node('allocationSimulationStatus');
  const result = node('allocationSimulationReport');
  const mode = node('allocationPlanMode'), period = node('allocationPeriod');
  const etf = () => mode.value === 'etf';
  const saveButton = editor.querySelector('[type=submit]');
  let draft = new Map(), pending = false, report = null, revision;

  function budgetLabel() {
    node('allocationBudgetLabel').textContent = etf() && period.value === 'once' ? 'Einmalbetrag in EUR' : 'Monatsbetrag in EUR';
    simulation.setAttribute('aria-label', etf() ? 'ETF-Budget verteilen' : 'Monatsbetrag verteilen');
  }

  function etfBasis() {
    const {accounts, providers, positions} = getModel();
    return allocationPlanBasis({accounts, providers, positions: positions.filter(p => p.kind === 'etf')},
      'instrument', account.value);
  }

  function etfDraft() {
    if (revision !== getRevision()) throw Error('Datenstand geändert. Bearbeiten abbrechen und ETF-Plan erneut prüfen.');
    if (account.selectedIndex < 1) throw Error('Wähle ein Konto oder „Alle Konten“.');
    if (!draft.size && !etfBasis().rows.size) throw Error('Keine ETFs in diesem Umfang. Prüfe das gewählte Konto.');
    const targets = [];
    for (const [id, input] of draft) {
      if (!input.trim()) continue; // Only an explicit zero is a zero-weight target.
      if (!/^\d{1,3}(?:[.,]\d{1,2})?$/.test(input.trim())) {
        throw Error(etfBasis().rows.get(id).name + ' · Zielgewicht mit höchstens zwei Nachkommastellen eingeben.');
      }
      targets.push({id, weight: Number(parseAllocationCents(input))});
    }
    return {kind: 'etf', accountId: account.value, targets};
  }

  function renderETF() {
    const saved = getETFPlan();
    const editing = !editor.hidden;
    edit.textContent = saved ? 'ETF-Plan bearbeiten' : 'ETF-Plan anlegen';
    openSimulation.hidden = !saved && !editing;
    openSimulation.textContent = simulation.hidden ? 'ETF-Budget verteilen' : 'Budget ausblenden';
    // Keep changing reports below the inputs so typing never moves the focused field.
    if (simulation.hidden) status.after(allocation);
    else simulationStatus.before(allocation);
    allocation.replaceChildren();
    result.replaceChildren();
    simulationStatus.textContent = '';
    if (!editing && !saved) return;
    try {
      const plan = editing ? etfDraft() : saved;
      const hasBudget = !simulation.hidden && Boolean(budget.value.trim());
      const cents = hasBudget ? parseAllocationCents(budget.value) : 0n;
      const preview = simulateEtfAllocation(getModel(), plan, cents);
      const {scope, total, problems, rows, remainder} = preview;
      allocation.innerHTML = '<p class="small-help">' + esc((editing ? 'Entwurf' : 'Gespeichert') + ' · ' + scope +
        (preview.blocked ? ' · Bekannter ETF-Wert ' : ' · ETF-Gesamtwert ') + amount(exact(total))) + '</p>';
      if (preview.blocked) {
        allocation.insertAdjacentHTML('beforeend', '<ul>' + problems.map(text => '<li>' + esc(text) + '</li>').join('') + '</ul>');
        if (!simulation.hidden) simulationStatus.textContent = 'Prüfe die Hinweise zum ETF-Plan.' +
          (hasBudget ? ' Unverteilt ' + amount(allocationCentsEUR(remainder)) + '.' : '');
        return;
      }
      const details = list(rows.map(row => item(row, [
        ['Ist', amount(row.before) + ' · ' + share(row.beforePercent)],
        ['Soll', share(row.weight / 100)],
        ...(hasBudget ? [
          ['Zukauf', amount(allocationCentsEUR(row.assigned))],
          ['Nachher', amount(row.after) + ' · ' + share(row.afterPercent)],
          ['Neue Abweichung', deviation(row.afterDeviationPoints, signed, ' Prozentpunkte', .01) + ' · ' +
            deviation(row.afterDeviationEUR, signedEUR, '', .01)]
        ] : [])
      ])));
      if (hasBudget) {
        result.innerHTML = details;
        simulationStatus.textContent = 'Zugewiesen ' + amount(allocationCentsEUR(cents - remainder)) +
          ' · Unverteilbarer Rest ' + amount(allocationCentsEUR(remainder)) + '.';
      } else {
        allocation.insertAdjacentHTML('beforeend', details);
        if (!simulation.hidden) simulationStatus.textContent = 'Budget eingeben.';
      }
    } catch (failure) {
      (simulation.hidden ? allocation : simulationStatus).textContent = failure.message;
    }
  }

  function closeSimulation(focus = false) {
    if (simulation.hidden) return;
    simulation.hidden = true;
    status.after(allocation);
    budget.value = '';
    simulationStatus.textContent = '';
    result.replaceChildren();
    openSimulation.setAttribute('aria-expanded', 'false');
    if (etf() && focus) renderETF();
    if (focus) (openSimulation.hidden ? edit : openSimulation).focus();
  }

  function renderSimulation() {
    if (etf()) return renderETF();
    if (simulation.hidden || !report) return;
    result.replaceChildren();
    if (!budget.value.trim()) {
      simulationStatus.textContent = 'Monatsbetrag eingeben.';
      return;
    }
    try {
      const cents = parseAllocationCents(budget.value);
      const preview = simulateAllocation(report.plan, report.basis, cents);
      const remainder = amount(allocationCentsEUR(preview.remainder));
      if (preview.blocked) {
        simulationStatus.textContent = 'Bewertung unvollständig. Unverteilbarer Rest ' + remainder + '.';
        return;
      }
      result.innerHTML = list(preview.rows.map(row => item(row, [
        ['Vorher', amount(row.before) + ' · ' + share(row.beforePercent)],
        ['Zuteilung', amount(allocationCentsEUR(row.assigned))],
        ['Nachher', amount(row.after) + ' · ' + share(row.afterPercent)]
      ])));
      const recipients = preview.rows.filter(row => row.assigned > 0n);
      const distribution = recipients.length <= 4 ? recipients.map(row =>
        row.name + ' ' + amount(allocationCentsEUR(row.assigned))).join(', ') : recipients.length + ' Ziele';
      simulationStatus.textContent = 'Zugewiesen ' + amount(allocationCentsEUR(cents - preview.remainder)) +
        (distribution ? ' · ' + distribution : '') + '. Unverteilbarer Rest ' + remainder + '.';
    } catch (failure) {
      simulationStatus.textContent = failure.message;
    }
  }

  function render() {
    if (!root.open) return;
    if (etf()) return renderETF();
    const model = getModel();
    const plan = model.settings.allocationPlan;
    edit.textContent = plan ? 'Zielplan bearbeiten' : 'Zielplan anlegen';
    if (!plan) {
      report = null;
      allocation.textContent = '';
      openSimulation.hidden = true;
      closeSimulation();
      return;
    }
    const basis = allocationPlanBasis(model, plan.kind, plan.accountId, types);
    report = {plan, basis};
    const blocked = basis.problems.length > 0;
    openSimulation.hidden = blocked && simulation.hidden;
    const basisLabel = blocked ? 'Nenner offen · bekannte Teilsumme ' + amount(exact(basis.total))
      : 'Nenner ' + amount(exact(basis.total));
    const liabilities = basis.unknownLiabilities ? ' · Verbindlichkeiten teilweise unbewertet'
      : basis.liabilities !== '0' ? ' · Verbindlichkeiten separat ' + amount(basis.liabilities) : '';
    allocation.innerHTML = '<p class="small-help">' + esc((plan.kind === 'class' ? 'Anlageklassen' : 'Instrumente') +
      ' · ' + basis.scope + ' · ' + basisLabel + liabilities) + '</p>' +
      (blocked ? '<p>Gewichte und Abweichungen offen</p><ul>' + basis.problems.map(problem => '<li>' + esc(problem) + '</li>').join('') + '</ul>'
        : !basis.total ? '<p class="small-help">Kein positiver Bestand. Ist-Gewichte sind offen.</p>' : '') +
      list(allocationPlanReport(plan, basis).map(row => item(row, [
        ['Ist', amount(row.missing ? null : exact(row.value)) + ' · ' + share(row.actual)],
        ['Soll', share(row.weight / 100)],
        ['Ist minus Soll', deviation(row.deviationPoints, signed, ' Prozentpunkte', .01) + ' · ' +
          deviation(row.deviationEUR, signedEUR, '', .01)]
      ])));
    renderSimulation();
  }

  function renderEditor() {
    const basis = etf() ? etfBasis() : allocationPlanBasis(getModel(), kind.value, account.value, types);
    if (etf()) {
      draft.clear();
      if (account.selectedIndex > 0) {
        const saved = getETFPlan();
        const previous = new Map(saved?.accountId === account.value ?
          saved.targets.map(row => [row.id, percentage.format(row.weight / 100)]) : []);
        for (const row of basis.rows.values()) if (row.selectable) draft.set(row.id, previous.get(row.id) ?? '');
      }
    } else {
      const available = [...basis.rows.values()].filter(row => row.selectable && !draft.has(row.id));
      target.innerHTML = available.length ? available.map(row => option(row.id, row.name)).join('')
        : option('', 'Keine weiteren Ziele');
      target.disabled = add.disabled = !available.length;
    }
    weights.innerHTML = [...draft].map(([id, value]) => {
      const name = basis.rows.get(id)?.name ?? id;
      const removeTarget = etf() ? '' : '<button class="btn outline" type="button" data-remove="' + esc(id) +
        '" aria-label="' + esc('Ziel entfernen · ' + name) + '">Entfernen</button>';
      return '<div class="allocation-plan-fields"><label class="field"><span>' + esc(name) + ' in %</span>' +
        '<input type="text" inputmode="decimal" autocomplete="off" maxlength="6" data-weight="' + esc(id) +
        '" value="' + esc(value) + '"></label>' + removeTarget + '</div>';
    }).join('');
    if (etf()) renderETF();
  }

  function option(id, label) {
    return '<option value="' + esc(id) + '">' + esc(label) + '</option>';
  }

  function closeEditor(focus = true) {
    editor.hidden = true;
    weights.replaceChildren();
    edit.setAttribute('aria-expanded', 'false');
    draft.clear();
    error.textContent = '';
    if (etf() && focus) {
      closeSimulation();
      renderETF();
    }
    if (focus) edit.focus();
  }

  mode.addEventListener('change', () => {
    closeSimulation();
    closeEditor(false);
    status.textContent = '';
    period.value = 'once';
    budgetLabel();
    node('etfPlanHelp').hidden = node('etfWeightsHelp').hidden = node('etfBudgetPeriod').hidden = !etf();
    editor.querySelectorAll('[data-legacy-plan]').forEach(field => field.hidden = etf());
    if (!etf()) openSimulation.textContent = 'Monatsbetrag verteilen';
    saveButton.textContent = etf() ? 'ETF-Plan speichern' : 'Zielplan speichern';
    remove.textContent = etf() ? 'ETF-Plan entfernen' : 'Zielplan entfernen';
    render();
  });
  period.addEventListener('change', budgetLabel);

  edit.addEventListener('click', () => {
    if (!editor.hidden) {
      if (!pending) closeEditor();
      return;
    }
    closeSimulation();
    const model = getModel(), plan = etf() ? getETFPlan() : model.settings.allocationPlan;
    revision = getRevision();
    node('etfProtection').hidden = !etf();
    node('etfProtection').textContent = revision === null ?
      'Zum Speichern wird IndexedDB benötigt. Der Entwurf bleibt lokal in dieser Ansicht.' :
      plan === undefined ? 'Erst mit deiner Bestätigung wird das neue Datenformat aktiviert. Keine automatische Umstellung. ' + protection : protection;
    status.textContent = '';
    error.textContent = '';
    if (!etf()) kind.value = plan?.kind ?? 'class';
    account.innerHTML = (etf() ? '<option disabled>Bitte wählen</option>' : '') + option('', 'Alle Konten') + model.accounts.map(item => option(item.id,
      [item.name, model.providers.find(p => p.id === item.providerId)?.name].filter(Boolean).join(' · '))).join('');
    if (plan?.accountId && !model.accounts.some(item => item.id === plan.accountId)) {
      account.insertAdjacentHTML('beforeend', option(plan.accountId, 'Konto nicht mehr vorhanden'));
    }
    if (etf() && !plan) account.selectedIndex = 0;
    else account.value = plan?.accountId ?? '';
    draft = new Map((plan?.targets ?? []).map(row => [row.id, percentage.format(row.weight / 100)]));
    remove.hidden = !plan;
    if (etf()) {
      simulation.hidden = false;
      openSimulation.setAttribute('aria-expanded', 'true');
    }
    editor.hidden = false;
    edit.setAttribute('aria-expanded', 'true');
    renderEditor();
    (etf() ? account : kind).focus();
  });
  kind.addEventListener('change', () => {
    draft.clear();
    error.textContent = '';
    renderEditor();
  });
  account.addEventListener('change', () => { error.textContent = ''; renderEditor(); });
  add.addEventListener('click', () => {
    const id = target.value;
    if (!id) return;
    draft.set(id, '');
    renderEditor();
    [...weights.querySelectorAll('input')].find(input => input.dataset.weight === id)?.focus();
  });
  weights.addEventListener('input', event => {
    draft.set(event.target.dataset.weight, event.target.value);
    if (etf()) renderETF();
    error.textContent = '';
  });
  weights.addEventListener('click', event => {
    const button = event.target.closest('[data-remove]');
    if (!button) return;
    draft.delete(button.dataset.remove);
    error.textContent = '';
    renderEditor();
    (target.disabled ? kind : target).focus();
  });

  async function savePlan(deleting = false) {
    if (pending) return;
    try {
      if (!canSave()) throw Error('Speicherung derzeit nicht möglich. Prüfe den Speicherstatus.');
      let plan = null;
      if (etf()) {
        if (revision === null) throw Error('Der ETF-Plan benötigt aktiven IndexedDB-Speicher.');
        if (revision !== getRevision()) throw Error('Datenstand geändert. ETF-Plan erneut prüfen.');
        if (!deleting) plan = etfDraft();
        const preview = plan && simulateEtfAllocation(getModel(), plan, 0n);
        if (preview?.blocked) throw Error(preview.problems.join(' '));
        const first = getETFPlan() === undefined;
        const question = deleting ? 'Separaten ETF-Plan entfernen? Der Schutz bleibt aktiv.' :
          'Separaten ETF-Plan für „' + preview.scope + '“ speichern?' +
          (first ? ' Damit aktivierst du das neue Datenformat. Keine automatische Umstellung. ' + protection : '');
        if (!confirm(question + ' Der bisherige Zielplan bleibt unverändert.')) return;
      } else if (!deleting) {
        if (account.value && !getModel().accounts.some(item => item.id === account.value)) {
          throw Error('Wähle ein vorhandenes Konto.');
        }
        plan = validateAllocationPlan({kind: kind.value, accountId: account.value,
          targets: [...draft].map(([id, value]) => {
            if (!/^\d{1,3}(?:[.,]\d{1,2})?$/.test(value.trim())) throw Error('Gib jedes Zielgewicht zwischen 0 und 100 % mit höchstens zwei Nachkommastellen ein.');
            return {id, weight: Number(parseAllocationCents(value))};
          })});
      }
      pending = true;
      editor.inert = mode.disabled = true;
      if (etf()) await commitETF(plan, revision);
      else await commit(plan);
      closeEditor();
      status.textContent = etf() ? (plan ? 'ETF-Plan gespeichert.' : 'ETF-Plan entfernt. Schutz bleibt aktiv.') :
        (plan ? 'Zielplan gespeichert.' : 'Zielplan entfernt.');
    } catch (failure) {
      error.textContent = failure.message;
    } finally {
      editor.inert = mode.disabled = false;
      if (pending && !editor.hidden) (deleting ? remove : saveButton).focus();
      pending = false;
    }
  }
  editor.addEventListener('submit', event => {
    event.preventDefault();
    void savePlan();
  });
  remove.addEventListener('click', () => void savePlan(true));
  node('cancelAllocationPlan').addEventListener('click', () => closeEditor());
  openSimulation.addEventListener('click', () => {
    if (!simulation.hidden) return closeSimulation(true);
    if (!editor.hidden && !etf()) closeEditor();
    simulation.hidden = false;
    openSimulation.setAttribute('aria-expanded', 'true');
    renderSimulation();
    budget.focus();
  });
  budget.addEventListener('input', renderSimulation);
  node('cancelAllocationSimulation').addEventListener('click', () => closeSimulation(true));
  root.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    if (simulation.contains(event.target) && !simulation.hidden) closeSimulation(true);
    else if (editor.contains(event.target) && !editor.hidden && !pending) closeEditor();
  });
  root.addEventListener('toggle', render);
  return {render};
}
