import test from 'node:test';
import assert from 'node:assert/strict';
import {simulateEtfAllocation} from '../src/etf-allocation.js';
import {backup, blankModel, createAccount, createPosition, createProvider, safeImport} from '../src/model.js';
import {createCompleteBackup, unpackCompleteBackup} from '../src/complete-backup.js';
import {executeTransaction} from '../src/transactions.js';
import {units} from '../src/decimal.js';
import {aid, bid, cid, allocationPortfolio, halfPlan} from './allocation-plan-fixture.mjs';

const draft = {kind: 'etf', accountId: '', targets: [{id: aid, weight: 5000}, {id: bid, weight: 5000}]};
const providerId = 'synthetic';
function portfolio() {
  const model = blankModel();
  model.providers.push(createProvider({id: providerId, name: 'Testbank', type: 'broker'}));
  for (const [id, type] of [['Depot A', 'securities'], ['Depot B', 'securities'], ['Cash', 'checking'], ['Wallet', 'wallet']]) {
    model.accounts.push(createAccount({id, name: id, type, providerId}, model));
  }
  for (const [id, key, accountId, price] of [
    ['A', aid, 'Depot A', '550'], ['B', bid, 'Depot B', '400'], ['A2', aid, 'Depot B', '50']
  ]) {
    model.positions.push(createPosition({id, name: id, accountId, providerId, price, kind: 'etf',
      isin: key.split(':').at(-1), archived: id === 'A2'}, model));
    executeTransaction(model, {type: 'deliver_in', positionId: id, date: '2026-11-27', quantity: '1', unitPrice: price});
  }
  model.settings.allocationPlan = {kind: 'class', accountId: '', targets: [{id: 'cash', weight: 10000}]};
  return model;
}

function blocked(result, reason, budget = 20000n) {
  assert.deepEqual([result.blocked, result.rows, result.remainder], [true, [], budget]);
  assert.match(result.problems.join('\n'), reason);
}

function freezeInputs(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return;
  Object.freeze(value);
  for (const child of Object.values(value)) freezeInputs(child);
}

test('explicit ETF draft preserves the existing plan and journal before and after restoring the portfolio', () => {
  const original = portfolio();
  const restored = safeImport(unpackCompleteBackup(createCompleteBackup(JSON.parse(backup(original)))).data);
  assert.deepEqual(restored.settings.allocationPlan, original.settings.allocationPlan);
  for (const model of [original, restored]) {
    assert.equal(model.journalEntries.length, 3);
    freezeInputs(model);
    freezeInputs(draft);
    const before = JSON.stringify(model);
    const result = simulateEtfAllocation(model, draft, 20000n);
    assert.deepEqual([result.scope, result.total, result.problems, result.blocked, result.remainder],
      ['Alle Konten', units(1000), [], false, 0n]);
    assert.deepEqual(result.rows.map(r => [r.id, r.before, r.beforePercent, r.weight, r.assigned, r.after,
      r.afterPercent, r.afterDeviationPoints, r.afterDeviationEUR]), [
      [aid, '600', '60', 5000, 0n, '600', '50', '0', '0'],
      [bid, '400', '40', 5000, 20000n, '600', '50', '0', '0']
    ]);
    assert.equal(JSON.stringify(model), before);
  }
  for (const invalid of [halfPlan, original.settings.allocationPlan, {kind: 'etf', targets: draft.targets}]) {
    assert.throws(() => simulateEtfAllocation(original, invalid, 20000n), /ausdrücklich/);
  }
});

test('cash, wallet and same-ISIN non-ETFs cannot affect the ETF denominator or block it', () => {
  const model = portfolio();
  const expected = simulateEtfAllocation(model, draft, 20000n);
  for (const missing of [false, true]) {
    const extra = [
      {kind: 'cash', accountId: 'Cash', currency: missing ? 'USD' : 'EUR', price: 1},
      {kind: 'crypto', accountId: 'Wallet', price: missing ? 0 : 99,
        wallet: {enabled: true, chain: 'evm', address: '0x' + '1'.repeat(40)}},
      {kind: 'fund', accountId: 'Depot B', isin: 'IE00B4L5Y983', price: missing ? 0 : 100},
      {kind: 'etf', accountId: 'Depot B', valuationMode: 'excluded', price: 0},
      {kind: 'etf', accountId: 'Depot B', valuationMode: 'liability', price: 12}
    ].map((p, i) => createPosition({...p, providerId, id: 'extra-' + i, name: 'Extra', quantity: 500}, model));
    assert.deepEqual(simulateEtfAllocation({...model, positions: [...model.positions, ...extra]}, draft, 20000n), expected);
  }
});

test('only the selected accounts contribute, including archived real holdings and relevant quote or FX gaps', () => {
  const model = portfolio();
  const scoped = {...draft, accountId: 'Depot B'};
  const a = model.positions[0];
  Object.assign(a, {price: 0, priceExact: '0'});
  blocked(simulateEtfAllocation(model, draft, 20000n), /A · Depot A: Kurs fehlt/);
  const result = simulateEtfAllocation(model, scoped, 20000n);
  assert.deepEqual([result.scope, result.total, result.blocked], ['Depot B · Testbank', units(450), false]);
  assert.equal(result.rows.find(row => row.id === aid).assigned, 20000n);
  Object.assign(a, {price: 550, priceExact: '550', currency: 'USD', fxRate: null, fxRateExact: null});
  blocked(simulateEtfAllocation(model, draft, 20000n), /A · Depot A: EUR-Wechselkurs/);
  blocked(simulateEtfAllocation(model, {...draft, accountId: 'entfernt'}, 20000n), /Konto ist nicht mehr vorhanden/);
  blocked(simulateEtfAllocation(model, {...draft, accountId: 'Depot A'}, 20000n), /ie00b4l5y983.*kein bestätigter ETF/);
});

test('missing targets block even at 100%, explicit zero is valid, and malformed weights block', () => {
  const model = portfolio();
  const allA = {id: aid, weight: 10000};
  const run = targets => simulateEtfAllocation(model, {...draft, targets}, 20000n);
  blocked(run([allA]), /B .*Zielgewicht fehlt/);
  blocked(run([allA, {id: bid}]), /B .*Zielgewicht fehlt/);
  blocked(run([{id: aid, weight: 4999}, draft.targets[1]]), /zusammen 100 %/);
  blocked(run([allA, {id: bid, weight: -1}]), /zwischen 0 und 100/);
  blocked(run([allA, {id: aid, weight: 0}]), /eindeutige/);
  const targets = [allA, {id: bid, weight: 0}];
  assert.deepEqual(run(targets).rows.map(r => [r.id, r.assigned]), [[aid, 20000n], [bid, 0n]]);
  Object.assign(model.positions[1], {price: 0, priceExact: '0'});
  blocked(run(targets), /B · Depot B: Kurs fehlt/);
});

test('a fund, aliases, unconfirmed ISIN and absent ETF identities never become buy targets', () => {
  const model = allocationPortfolio();
  assert.equal(model.positions.find(p => p.id === 'b').kind, 'fund');
  blocked(simulateEtfAllocation(model, draft, 20000n), /ie00b4l5y983.*kein bestätigter ETF/);
  for (const id of [cid, 'fiat:eur', 'crypto:btc:native', 'B', bid.toUpperCase()]) {
    blocked(simulateEtfAllocation(portfolio(), {...draft, targets: [draft.targets[0], {id, weight: 5000}]}, 20000n),
      /kein bestätigter ETF/);
  }
  const unconfirmed = portfolio();
  Object.assign(unconfirmed.positions[1], {name: 'A', isin: 'IE00B4L5Y984'});
  blocked(simulateEtfAllocation(unconfirmed, draft, 20000n), /A: bestätigte ETF-Zuordnung fehlt/);
});

test('zero and odd cent budgets preserve exact cents and break equal gaps by PA01 ID', () => {
  const model = portfolio();
  const zero = simulateEtfAllocation(model, draft, 0n);
  assert.deepEqual(zero.rows.map(r => [r.assigned, r.after, r.afterDeviationPoints, r.afterDeviationEUR]),
    [[0n, '600', '10', '100'], [0n, '400', '-10', '-100']]);
  for (const positions of [model.positions, [...model.positions].reverse()]) {
    const result = simulateEtfAllocation({...model, positions}, draft, 20001n);
    assert.deepEqual(result.rows.map(r => [r.id, r.assigned]), [[aid, 0n], [bid, 20001n]]);
    assert.equal(result.rows.reduce((sum, r) => sum + r.assigned, result.remainder), 20001n);
  }
});

test('earmarked cents enter the basis once and reduce the distributable budget by the same amount', () => {
  const model = portfolio();
  const planned = new Map([[aid, 2500n], [bid, 5000n]]);
  const preview = simulateEtfAllocation(model, draft, 40000n, planned);
  assert.deepEqual(preview.rows.map(r => [r.id, r.before, r.assigned, r.after]),
    [[aid, '600', 10000n, '700'], [bid, '400', 30000n, '700']]);
  assert.equal(preview.remainder, 0n);
  const fixed = simulateEtfAllocation(model, draft, 7500n, planned);
  assert.deepEqual(fixed.rows.map(r => [r.assigned, r.after, r.afterDeviationEUR]),
    [[2500n, '625', '87.5'], [5000n, '450', '-87.5']]);
  assert.equal(fixed.remainder, 0n);
  blocked(simulateEtfAllocation(model, draft, 7499n, planned), /überschreiten/, 7499n);
  assert.throws(() => simulateEtfAllocation(model, draft, 20000n, [[aid, 1n], [aid, 1n]]), /eindeutig/);
  for (const pair of [[cid, 1n], [aid, -1n], [aid, 0.1]]) {
    assert.throws(() => simulateEtfAllocation(model, draft, 20000n, new Map([pair])), /Teilbetrag/);
  }
});
