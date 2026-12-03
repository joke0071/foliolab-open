import {instrumentAllocation} from './allocation-ui.js';
import {SCALE, units, exact, div} from './decimal.js';
import {positionFX} from './fx-state.js';
import {displayQuotePrice} from './quote-quality.js';

const weightTotal = 10000n;
const cent = SCALE / 100n;
const classIds = new Set(['etf', 'stock', 'fund', 'crypto', 'cash', 'other']);

export function validateAllocationPlan(plan) {
  if (plan == null) return null;
  if (!['class', 'instrument'].includes(plan.kind) ||
      typeof plan.accountId !== 'string' || plan.accountId.length > 120 ||
      !Array.isArray(plan.targets) || !plan.targets.length || plan.targets.length > 5000) {
    throw Error('Der Zielplan ist ungültig.');
  }
  const ids = new Set();
  let total = 0;
  const targets = plan.targets.map(target => {
    const {id, weight} = target ?? {};
    const validId = typeof id === 'string' && id.length <= 512 &&
      (plan.kind === 'class' ? classIds.has(id) : /^(security:isin|crypto|fiat):[^\s]+$/.test(id));
    if (!validId || ids.has(id)) throw Error('Jedes Ziel braucht eine eindeutige, bestätigte Kennung.');
    if (!Number.isInteger(weight) || weight < 0 || weight > Number(weightTotal)) {
      throw Error('Zielgewichte müssen zwischen 0 und 100 % liegen.');
    }
    ids.add(id);
    total += weight;
    return {id, weight};
  });
  if (total !== Number(weightTotal)) throw Error('Die Zielgewichte müssen zusammen 100 % ergeben.');
  return {kind: plan.kind, accountId: plan.accountId, targets};
}

export function allocationPlanBasis(model, kind, accountId, types) {
  const account = model.accounts.find(item => item.id === accountId);
  const scope = !accountId ? 'Alle Konten' : account
    ? [account.name, model.providers.find(p => p.id === account.providerId)?.name].filter(Boolean).join(' · ')
    : 'Gespeichertes Konto';
  const positions = accountId ? model.positions.filter(p => p.accountId === accountId) : model.positions;
  const report = instrumentAllocation(positions, {includeZero: true});
  const rows = new Map();
  if (kind === 'class') {
    for (const [id, name] of Object.entries(types)) rows.set(id, {id, name, value: 0n, missing: false, selectable: true});
  }
  let total = 0n;
  const problems = [];
  if (accountId && !account) problems.push('Das gewählte Konto ist nicht mehr vorhanden.');
  for (const group of report.rows) {
    for (const {position, value} of group.members) {
      const id = kind === 'class' ? (classIds.has(position.kind) ? position.kind : 'other') : group.key;
      const row = rows.get(id) ?? {id, name: group.identity ? group.name + ' · ' + group.identity : group.name,
        value: 0n, missing: false, selectable: !id.startsWith('position:')};
      rows.set(id, row);
      if (value === null) {
        row.missing = true;
        const reasons = [];
        if (displayQuotePrice(position) === null) reasons.push('Kurs fehlt');
        if (positionFX(position).state !== 'known') reasons.push('EUR-Wechselkurs fehlt oder ist widersprüchlich');
        const accountName = model.accounts.find(item => item.id === position.accountId)?.name;
        problems.push([position.name, accountName].filter(Boolean).join(' · ') + ': ' +
          (reasons.join(', ') || 'EUR-Bewertung fehlt'));
      } else {
        const amount = units(value);
        row.value += amount;
        total += amount;
      }
    }
  }
  return {scope, total, problems, rows, liabilities: report.liabilities, unknownLiabilities: report.unknownLiabilities};
}

function targetName(id) {
  if (id.startsWith('security:isin:')) return id.slice('security:isin:'.length).toUpperCase();
  if (id.startsWith('fiat:')) return id.slice('fiat:'.length).toUpperCase() + '-Guthaben';
  return id;
}

function percent(value, total) {
  return total ? exact(div(value * 100n, total)) : null;
}

export function allocationPlanReport(plan, basis) {
  const weights = new Map(plan.targets.map(target => [target.id, target.weight]));
  const rows = [...basis.rows.values()].filter(row => row.value || row.missing || weights.has(row.id));
  for (const id of weights.keys()) {
    if (!basis.rows.has(id)) rows.push({id, name: targetName(id), value: 0n, missing: false});
  }
  return rows.map(row => {
    const weight = weights.get(row.id) ?? 0;
    const actual = basis.problems.length ? null : percent(row.value, basis.total);
    return {...row, weight, actual,
      deviationPoints: actual === null ? null : exact(units(actual) - BigInt(weight) * cent),
      deviationEUR: basis.problems.length ? null : exact(row.value - basis.total * BigInt(weight) / weightTotal)};
  });
}

export function parseAllocationCents(input) {
  const value = input.trim();
  if (!/^\d{1,15}(?:[.,]\d{1,2})?$/.test(value)) {
    throw Error('Gib einen Betrag ab 0 mit höchstens zwei Nachkommastellen ein.');
  }
  return units(value) / cent;
}

export function simulateAllocation(plan, basis, budget) {
  if (typeof budget !== 'bigint' || budget < 0n) throw Error('Ungültiger Monatsbetrag.');
  const rows = allocationPlanReport(plan, basis);
  if (basis.problems.length) return {rows: [], remainder: budget, blocked: true};
  const financed = basis.total + budget * cent;
  // Common denominator for every positive shortfall. No EUR or cent rounding
  // before the final largest-remainder pass.
  const shortfalls = rows.map(row => {
    const gap = financed * BigInt(row.weight) - row.value * weightTotal;
    return {id: row.id, gap: gap > 0n ? gap : 0n, assigned: 0n, fraction: 0n};
  });
  const sum = shortfalls.reduce((total, row) => total + row.gap, 0n);
  let remainder = budget;
  if (sum) {
    const ranked = shortfalls.filter(row => row.gap > 0n);
    for (const row of ranked) {
      const numerator = budget * row.gap;
      row.assigned = numerator / sum;
      row.fraction = numerator % sum;
      remainder -= row.assigned;
    }
    ranked.sort((a, b) => a.fraction !== b.fraction ? (a.fraction > b.fraction ? -1 : 1)
      : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    for (const row of ranked) {
      if (!remainder) break;
      row.assigned++;
      remainder--;
    }
  }
  const afterTotal = financed - remainder * cent;
  return {remainder, blocked: false, rows: rows.map((row, i) => {
    const assigned = shortfalls[i].assigned;
    const after = row.value + assigned * cent;
    return {id: row.id, name: row.name, assigned, before: exact(row.value), after: exact(after),
      beforePercent: row.actual, afterPercent: percent(after, afterTotal)};
  })};
}

export const allocationCentsEUR = amount => exact(amount * cent);
