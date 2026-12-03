import {exact} from './decimal.js';
import {allocationCentsEUR, allocationPlanBasis, allocationPlanReport, parseAllocationCents,
  simulateAllocation, validateAllocationPlan} from './allocation-plan.js';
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

export function bindAllocationPlan(root, {getModel, types, canSave, commit}) {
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
  let draft = new Map(), pending = false, report = null;

  function closeSimulation(focus = false) {
    if (simulation.hidden) return;
    simulation.hidden = true;
    budget.value = '';
    simulationStatus.textContent = '';
    result.replaceChildren();
    openSimulation.setAttribute('aria-expanded', 'false');
    if (focus) (openSimulation.hidden ? edit : openSimulation).focus();
  }

  function renderSimulation() {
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
    const basis = allocationPlanBasis(getModel(), kind.value, account.value, types);
    const available = [...basis.rows.values()].filter(row => row.selectable && !draft.has(row.id));
    target.innerHTML = available.length ? available.map(row => option(row.id, row.name)).join('')
      : option('', 'Keine weiteren Ziele');
    target.disabled = add.disabled = !available.length;
    weights.innerHTML = [...draft].map(([id, value]) => {
      const name = basis.rows.get(id)?.name ?? id;
      return '<div class="allocation-plan-fields"><label class="field"><span>' + esc(name) + ' in %</span>' +
        '<input type="text" inputmode="decimal" maxlength="6" data-weight="' + esc(id) + '" value="' + esc(value) +
        '"></label><button class="btn outline" type="button" data-remove="' + esc(id) +
        '" aria-label="' + esc('Ziel entfernen · ' + name) + '">Entfernen</button></div>';
    }).join('');
  }

  function option(id, label) {
    return '<option value="' + esc(id) + '">' + esc(label) + '</option>';
  }

  function closeEditor() {
    editor.hidden = true;
    edit.setAttribute('aria-expanded', 'false');
    draft.clear();
    error.textContent = '';
    edit.focus();
  }

  edit.addEventListener('click', () => {
    if (!editor.hidden) {
      if (!pending) closeEditor();
      return;
    }
    closeSimulation();
    const model = getModel(), plan = model.settings.allocationPlan;
    status.textContent = '';
    error.textContent = '';
    kind.value = plan?.kind ?? 'class';
    account.innerHTML = option('', 'Alle Konten') + model.accounts.map(item => option(item.id,
      [item.name, model.providers.find(p => p.id === item.providerId)?.name].filter(Boolean).join(' · '))).join('');
    if (plan?.accountId && !model.accounts.some(item => item.id === plan.accountId)) {
      account.insertAdjacentHTML('beforeend', option(plan.accountId, 'Konto nicht mehr vorhanden'));
    }
    account.value = plan?.accountId ?? '';
    draft = new Map((plan?.targets ?? []).map(row => [row.id, percentage.format(row.weight / 100)]));
    remove.hidden = !plan;
    editor.hidden = false;
    edit.setAttribute('aria-expanded', 'true');
    renderEditor();
    kind.focus();
  });
  kind.addEventListener('change', () => {
    draft.clear();
    error.textContent = '';
    renderEditor();
  });
  account.addEventListener('change', renderEditor);
  add.addEventListener('click', () => {
    const id = target.value;
    if (!id) return;
    draft.set(id, '');
    renderEditor();
    [...weights.querySelectorAll('input')].find(input => input.dataset.weight === id)?.focus();
  });
  weights.addEventListener('input', event => {
    draft.set(event.target.dataset.weight, event.target.value);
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
      if (!deleting && account.value && !getModel().accounts.some(item => item.id === account.value)) {
        throw Error('Wähle ein vorhandenes Konto.');
      }
      const plan = deleting ? null : validateAllocationPlan({kind: kind.value, accountId: account.value,
        targets: [...draft].map(([id, value]) => {
          if (!/^\d{1,3}(?:[.,]\d{1,2})?$/.test(value.trim())) throw Error('Gib jedes Zielgewicht zwischen 0 und 100 % mit höchstens zwei Nachkommastellen ein.');
          return {id, weight: Number(parseAllocationCents(value))};
        })});
      pending = true;
      editor.inert = true;
      await commit(plan);
      closeEditor();
      status.textContent = plan ? 'Zielplan gespeichert.' : 'Zielplan entfernt.';
    } catch (failure) {
      error.textContent = failure.message;
    } finally {
      pending = false;
      editor.inert = false;
    }
  }
  editor.addEventListener('submit', event => {
    event.preventDefault();
    void savePlan();
  });
  remove.addEventListener('click', () => void savePlan(true));
  node('cancelAllocationPlan').addEventListener('click', closeEditor);
  openSimulation.addEventListener('click', () => {
    if (!simulation.hidden) return closeSimulation(true);
    if (!editor.hidden) closeEditor();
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
