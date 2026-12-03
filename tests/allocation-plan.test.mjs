import test from 'node:test';
import assert from 'node:assert/strict';
import {allocationPlanBasis, allocationPlanReport, parseAllocationCents, simulateAllocation,
  validateAllocationPlan} from '../src/allocation-plan.js';
import {instrumentAllocation} from '../src/allocation-ui.js';
import {backup, blankModel, createPosition, safeImport, TYPES} from '../src/model.js';
import {createCompleteBackup, unpackCompleteBackup} from '../src/complete-backup.js';
import {aid, bid, allocationOracle, allocationPortfolio, centOracle, centPlan, halfPlan} from './allocation-plan-fixture.mjs';

const basisFor = (model, plan) => allocationPlanBasis(model, plan.kind, plan.accountId, TYPES);
const forId = (rows, id) => rows.find(row => row.id === id);
const classPlan = {kind: 'class', accountId: '', targets: [{id: 'etf', weight: 5000}, {id: 'fund', weight: 5000}]};
const restore = model => safeImport(unpackCompleteBackup(createCompleteBackup(
  JSON.parse(backup(model)), {settings: model.settings, drive: {}})).data, {migrate: true});

test('same PA01 identities and EUR across depots, with a separate scoped denominator', () => {
  const model = allocationPortfolio();
  const actual = instrumentAllocation(model.positions);
  const basis = basisFor(model, halfPlan);
  assert.equal(basis.total, 1000n * 10n ** 18n);
  const rows = allocationPlanReport(halfPlan, basis);
  for (const {id, value, actual: share, points, euros} of allocationOracle.rows) {
    const row = forId(rows, id), pa01 = actual.rows.find(item => item.key === id);
    assert.deepEqual([pa01.value, pa01.percent, row.actual, row.deviationPoints, row.deviationEUR],
      [value, Number(share), share, points, euros]);
  }
  assert.equal(actual.rows.find(item => item.key === aid).members.length, 2);
  const scoped = basisFor(model, {...halfPlan, accountId: 'depot-2'});
  assert.match(scoped.scope, /Depot 2/);
  assert.equal(scoped.total, 450n * 10n ** 18n);
  const classRows = allocationPlanReport(classPlan, basisFor(model, classPlan));
  assert.deepEqual(classRows.map(row => [row.id, row.actual]), [['etf', '60'], ['fund', '40']]);
});

test('validation, empty and old portfolios and the complete-backup settings contract', () => {
  const model = allocationPortfolio();
  model.settings.allocationPlan = halfPlan;
  model.settings.coinGeckoKey = 'SYNTHETIC_OPTIONAL_KEY';
  const restored = restore(model);
  assert.deepEqual(restored.settings.allocationPlan, halfPlan);
  assert.equal(restored.settings.coinGeckoKey, '');
  assert.deepEqual(safeImport(JSON.parse(backup(model))).settings.allocationPlan, halfPlan);
  assert.deepEqual(unpackCompleteBackup(createCompleteBackup(model)).data.settings.allocationPlan, halfPlan);
  assert.equal(safeImport({...blankModel(), settings: {showSmall: true}}).settings.allocationPlan, null);
  assert.deepEqual(validateAllocationPlan({...halfPlan, targets: [{id: aid, weight: 10000}, {id: bid, weight: 0}]}).targets[1],
    {id: bid, weight: 0});
  for (const targets of [[], [{id: aid, weight: 9999}], [{id: aid, weight: 10001}, {id: bid, weight: -1}],
    [{id: aid, weight: 5000}, {id: aid, weight: 5000}], [{id: 'position:unverified', weight: 10000}]]) {
    assert.throws(() => validateAllocationPlan({...halfPlan, targets}));
  }
  const empty = basisFor(blankModel(), classPlan);
  const preview = simulateAllocation(classPlan, empty, 200n);
  assert.equal(preview.remainder, 0n);
  assert.deepEqual(preview.rows.map(row => [row.assigned, row.beforePercent, row.afterPercent]),
    [[100n, null, '50'], [100n, null, '50']]);
});

test('missing valuation blocks all quotas and the simulation within the affected scope', () => {
  const model = allocationPortfolio();
  model.positions.find(p => p.id === 'b').priceExact = '0';
  model.positions.find(p => p.id === 'b').price = 0;
  model.positions.push(
    {...model.positions[0], id: 'excluded', price: 888, priceExact: '888', valuationMode: 'excluded'},
    {...model.positions[0], id: 'liability', price: 50, priceExact: '50', valuationMode: 'liability'},
    {...model.positions[0], id: 'zero', isin: '', quantity: 0, quantityExact: '0', price: 0, priceExact: '0'}
  );
  const full = basisFor(model, halfPlan);
  assert.deepEqual(full.problems, ['B · Depot 2: Kurs fehlt']);
  assert.equal(full.liabilities, '-50');
  assert.equal(full.total, 600n * 10n ** 18n);
  for (const row of allocationPlanReport(halfPlan, full)) {
    assert.deepEqual([row.actual, row.deviationPoints, row.deviationEUR], [null, null, null]);
  }
  assert.deepEqual(simulateAllocation(halfPlan, full, 20000n), {rows: [], remainder: 20000n, blocked: true});
  const first = basisFor(model, {...halfPlan, accountId: 'depot-1'});
  assert.deepEqual(first.problems, []);
  assert.equal(first.total, 550n * 10n ** 18n);
  const usd = createPosition({id:'usd', name:'USD', accountId:'depot-2', providerId:'synthetic-broker',
    kind:'cash', quantity:1, price:1, currency:'USD'}, model);
  model.positions.push(usd);
  assert.ok(basisFor(model, halfPlan).problems.some(problem => /USD.*EUR-Wechselkurs/.test(problem)));
});

test('one-time simulation matches the independent oracle, through restore', () => {
  const model = allocationPortfolio();
  model.settings.allocationPlan = halfPlan;
  for (const state of [model, restore(model)]) {
    const before = JSON.stringify(state);
    const basis = basisFor(state, halfPlan);
    const output = simulateAllocation(halfPlan, basis, allocationOracle.budget);
    assert.equal(output.remainder, 0n);
    for (const {id, deposit, value, after, afterPercent} of allocationOracle.rows) {
      const row = forId(output.rows, id);
      assert.deepEqual([row.assigned, row.before, row.after, row.afterPercent], [deposit, value, after, afterPercent]);
    }
    const zero = simulateAllocation(halfPlan, basis, 0n);
    assert.ok(zero.rows.every(row => row.before === row.after && row.assigned === 0n));
    for (const budget of [1n, 12345n, 100000n]) {
      const preview = simulateAllocation(halfPlan, basis, budget);
      assert.equal(preview.rows.reduce((sum, row) => sum + row.assigned, preview.remainder), budget);
    }
    const byClass = simulateAllocation(classPlan, basisFor(state, classPlan), 20000n);
    assert.deepEqual(byClass.rows.map(row => [row.id, row.assigned]), [['etf', 0n], ['fund', 20000n]]);
    assert.equal(JSON.stringify(state), before);
  }
  assert.equal(parseAllocationCents('0,02'), 2n);
  for (const input of ['-1', '1.001', '5e2', 'NaN']) assert.throws(() => parseAllocationCents(input));
});

test('two cents cover two equal gaps by stable ID across display order and Restore', () => {
  const original = allocationPortfolio({tie: true});
  original.settings.allocationPlan = centPlan;
  for (const model of [original, restore(original)]) {
    const basis = basisFor(model, centPlan);
    const checks = [basis, {...basis, rows: new Map([...basis.rows].reverse())}];
    for (const candidate of checks) {
      const result = simulateAllocation(model.settings.allocationPlan, candidate, centOracle.budget);
      assert.equal(result.remainder, 0n);
      assert.deepEqual(result.rows.filter(row => row.assigned === 1n).map(row => row.id).sort(), centOracle.recipients);
      assert.equal(result.rows.reduce((sum, row) => sum + row.assigned, 0n), centOracle.budget);
    }
  }
});
