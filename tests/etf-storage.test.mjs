import test from 'node:test';
import assert from 'node:assert/strict';
import {backup, blankModel, persist, safeImport, modelETFPlan, storedPortfolioError} from '../src/model.js';
import {createCompleteBackup, unpackCompleteBackup} from '../src/complete-backup.js';
import {configureBackupPassword, encryptWithBackupPassword, decryptPasswordBackup} from '../src/backup-vault.js';
import {validateBackupImportUndo} from '../src/atomic-storage.js';
import {writeBookingCSV} from '../src/booking-csv.js';
import {replayJournalQuantities} from '../src/transactions.js';
import {setArchivePresentation} from '../src/booking-history.js';
import {prepareHoldings, compareHoldingUpdates, prepareHoldingUpdates} from '../src/setup-holdings.js';
import {confirmUnifiedBitcoin, previewUnifiedBitcoin, readUnifiedBitcoinFiles} from '../src/unified-bitcoin.js';
import {ledgerModel, ledgerEvidence, ledgerCSV} from './ledger-live-fixture.mjs';
import {journal, proposal} from './w07-fixture.mjs';
import {dbMock} from './backup-vault-db-fixture.mjs';
import {aid, bid, halfPlan, allocationPortfolio} from './allocation-plan-fixture.mjs';

const plan = {...halfPlan, kind: 'etf'};
const encode = model => JSON.parse(backup(model, {omitRetiredTotals: true}));
const read = data => safeImport(data, {migrate: true});
const protect = (data, etfPlan = plan) => ({...data, version: 10, etfBaseVersion: data.version, etfPlan});
function sample() {
  const model = allocationPortfolio();
  model.positions.find(p => p.id === 'b').kind = 'etf';
  model.settings.allocationPlan = {kind: 'class', accountId: '', targets: [{id: 'fund', weight: 10000}]};
  return encode(model);
}

test('unchanged v3–8 and protected v10 preserve the exact economic base, including booking CSV', () => {
  const archive = journal();
  setArchivePresentation(archive, {bookingIds: [archive.bookings[0].id]});
  const wallet = ledgerEvidence(ledgerModel());
  const input = {receipts: wallet.purchaseEvidence.receipts, operations: readUnifiedBitcoinFiles([ledgerCSV()]).operations};
  const v5 = confirmUnifiedBitcoin(wallet, input, 'wallet', {confirmed: true, externalFunding: true,
    baseline: previewUnifiedBitcoin(wallet, input, 'wallet').baseline});
  const v6 = {...blankModel(), version: 6, csvSourceState: {version: 1, bindings: [], links: []}};
  const v7 = prepareHoldings(blankModel(), {date: '2025-04-10', rows: [{type: 'fixed', account: 'Synthetic', quantity: '100'}]}).draft;
  const model = journal(), {view, bindings} = proposal(model);
  const v8 = prepareHoldingUpdates(model, compareHoldingUpdates(model, view, bindings)).draft;
  for (const [index, source] of [journal(), archive, v5, v6, v7, v8].entries()) {
    const raw = encode(source), original = read(raw);
    assert.equal(raw.version, index + 3);
    assert.equal(modelETFPlan(original), undefined);
    assert.deepEqual(encode(original), raw);
    const protectedData = protect(raw, null);
    const restored = read(read(protectedData));
    assert.equal(modelETFPlan(restored), null);
    assert.deepEqual(encode(restored), protectedData);
    assert.equal(writeBookingCSV(restored), writeBookingCSV(original));
    assert.deepEqual(encode(read(createCompleteBackup(restored).data)), protectedData);
    assert.deepEqual(createCompleteBackup(protectedData).data, protectedData);
  }
});

test('strict ETF envelope, unknown v9, mismatched base and unchecked fields fail closed', () => {
  const source = sample(), valid = protect(source);
  for (const invalid of [
    {...source, etfPlan: plan}, {...source, etfBaseVersion: 3}, {...source, etfPlans: {}},
    {...source, version: 9}, {...source, version: 11}, {...source, version: 10},
    ...[undefined, null, 1, 2, 4, 5, 6, 7, 8, 9, 10, '3'].map(etfBaseVersion => ({...valid, etfBaseVersion})),
    {...valid, journalHistoryVersion: undefined}, {...valid, setupBaseVersion: 3}, {...valid, observationBaseVersion: 3},
    {...valid, etfPlans: {}}, {...valid, etfPlan: undefined}
  ]) assert.throws(() => read(invalid));
  for (const etfPlan of [halfPlan, {...plan, accountId: 'depot-1'}, {...plan, accountId: 'gone'},
    {...plan, budget: 123}, {...plan, targets: [{id: aid, weight: 10000, scenario: true}]},
    ...[[{id: aid, weight: 9999}], [{id: aid, weight: 10000}, {id: aid, weight: 0}],
      [{id: bid, weight: 0.5}, {id: aid, weight: 9999.5}], [{id: 'fiat:eur', weight: 10000}],
      [{id: 'security:isin:ie00b4l5y984', weight: 10000}], [{id: 'B', weight: 10000}]].map(targets => ({...plan, targets}))
  ]) assert.throws(() => read({...valid, etfPlan}));
  const zero = {...plan, targets: [{id: aid, weight: 10000}, {id: bid, weight: 0}]};
  assert.deepEqual(modelETFPlan(read(protect(source, zero))), zero);
  assert.throws(() => persist(read(valid), {getItem: () => null}), /IndexedDB/);
  assert.equal(storedPortfolioError({version: 9}, Error()).code, 'newer-portfolio-version');
});

test('JSON and encrypted v2 preserve both plans and a protected undo without optional settings', async t => {
  const db = globalThis.indexedDB;
  t.after(() => {globalThis.indexedDB = db;});
  globalThis.indexedDB = dbMock().indexedDB;
  const key = 'synthetic-ETF-storage';
  await configureBackupPassword(key, key);
  const base = sample(), data = protect(base);
  data.importUndo = {version: 1, operation: {kind: 'import', id: 'import', createdAt: Date.now()}, before: protect(base)};
  const original = read(base);
  for (const config of [null, {settings: {...original.settings, showSmall: false}, drive: {}}]) {
    const payload = createCompleteBackup(data, config);
    const envelope = JSON.parse(await encryptWithBackupPassword(JSON.stringify(payload)));
    const unpacked = unpackCompleteBackup(JSON.parse(await decryptPasswordBackup(envelope, key)));
    assert.equal(unpacked.configuration === null, !config);
    assert.deepEqual(unpacked.data.importUndo, data.importUndo);
    validateBackupImportUndo(unpacked.data.importUndo);
    for (const raw of [JSON.parse(JSON.stringify(data)), unpacked.data, unpacked.data.importUndo.before]) {
      const restored = read(read(raw));
      assert.deepEqual(modelETFPlan(restored), plan);
      assert.deepEqual(restored.settings.allocationPlan, original.settings.allocationPlan);
      assert.deepEqual(replayJournalQuantities(restored, {includeCosts: true}), replayJournalQuantities(original, {includeCosts: true}));
      assert.deepEqual(encode(restored), protect(base));
    }
  }
});

test('undo cannot smuggle in another format, change the plan or nest another undo', () => {
  const base = sample(), data = protect(base);
  const operation = {kind: 'import', id: 'import', createdAt: Date.now()};
  for (const [outer, before] of [[base, data], [data, base], [data, protect(base, null)],
    [data, {...data, importUndo: {version: 1, operation, before: data}}], [data, {...data, etfBaseVersion: 9}]]) {
    const invalid = {...outer, importUndo: {version: 1, operation, before}};
    assert.throws(() => read(invalid));
    assert.throws(() => createCompleteBackup(invalid));
    assert.throws(() => unpackCompleteBackup({...createCompleteBackup(outer), data: invalid}));
  }
});
