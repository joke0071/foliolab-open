import {allocationPlanBasis, allocationPlanReport, simulateAllocation, validateAllocationPlan} from './allocation-plan.js';
import {SCALE, exact, units} from './decimal.js';

const cent = SCALE / 100n;

// In-memory draft only. An empty accountId explicitly selects all accounts.
// Both the full budget and its already earmarked parts are integer cents.
export function simulateEtfAllocation(model, draft, budget, planned = new Map()) {
  if (draft?.kind !== 'etf' || typeof draft.accountId !== 'string') {
    throw Error('Separaten ETF-Plan und Kontenumfang ausdrücklich wählen.');
  }
  if (typeof budget !== 'bigint' || budget < 0n) throw Error('Ungültiger Monatsbetrag.');
  if (!(planned instanceof Map)) throw Error('ETF-Teilbeträge müssen je Ziel eindeutig sein.');
  const {accounts, providers} = model;
  const positions = model.positions.filter(p => p.kind === 'etf');
  const basis = allocationPlanBasis({accounts, providers, positions}, 'instrument', draft.accountId);
  const {scope, total, problems} = basis;
  const targets = Array.isArray(draft.targets) ? draft.targets : [];
  const weights = new Map(Array.from(targets, t => [t?.id, t?.weight]));
  for (const row of basis.rows.values()) {
    if (!row.selectable) problems.push(row.name + ': bestätigte ETF-Zuordnung fehlt.');
    else if (weights.get(row.id) == null) problems.push(row.name + ': Zielgewicht fehlt.');
  }
  for (const id of weights.keys()) {
    if (!basis.rows.get(id)?.selectable) problems.push(String(id) + ': kein bestätigter ETF im gewählten Umfang.');
  }
  let plan;
  try {
    plan = validateAllocationPlan({kind: 'instrument', accountId: draft.accountId, targets});
  } catch (error) {
    problems.push(error.message);
  }

  let remaining = budget;
  for (const [id, cents] of planned) {
    if (!weights.has(id) || typeof cents !== 'bigint' || cents < 0n) {
      throw Error('Ungültiger ETF-Teilbetrag oder fehlendes Ziel.');
    }
    remaining -= cents;
  }
  if (remaining < 0n) problems.push('Die vorgesehenen Teilbeträge überschreiten den Monatsbetrag.');
  const summary = {scope, total, problems};
  if (problems.length) return {...summary, blocked: true, rows: [], remainder: budget};

  const before = new Map(allocationPlanReport(plan, basis).map(row => [row.id, row]));
  // Only modify the disposable basis. The original model and the draft are never written.
  for (const [id, cents] of planned) basis.rows.get(id).value += cents * cent;
  basis.total += (budget - remaining) * cent;
  const preview = simulateAllocation(plan, basis, remaining);
  for (const row of preview.rows) basis.rows.get(row.id).value = units(row.after);
  basis.total += (remaining - preview.remainder) * cent;
  const after = new Map(allocationPlanReport(plan, basis).map(row => [row.id, row]));
  const rows = preview.rows.map(row => {
    const initial = before.get(row.id);
    const final = after.get(row.id);
    return {...row, weight: initial.weight, assigned: row.assigned + (planned.get(row.id) ?? 0n),
      before: exact(initial.value), beforePercent: initial.actual,
      afterDeviationPoints: final.deviationPoints, afterDeviationEUR: final.deviationEUR};
  });
  return {...summary, blocked: false, rows, remainder: preview.remainder};
}
