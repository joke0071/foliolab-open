import {chromium, firefox, webkit} from 'playwright';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {journal, proposal, csv, isin} from './w07-fixture.mjs';
import {prepareHoldingUpdates, compareHoldingUpdates} from '../src/setup-holdings.js';
import {allocationPortfolio, halfPlan} from './allocation-plan-fixture.mjs';

// SW663_ROOT points to a clean local checkout. Serve its unchanged modules in
// a separate namespace, sharing only this test context's same-origin IndexedDB.
const old = process.env.SW663_ROOT;
assert.ok(old);
const git = (...args) => execFileSync('git', ['-C', old, ...args], {encoding: 'utf8'}).trim();
assert.equal(git('rev-parse', 'HEAD'), '7562ec2e3837808f916876f1c9cb35dab4309ab0');
git('diff', '--exit-code', 'HEAD', '--', 'src');
const engine = process.env.ETF_ENGINE ?? 'chromium';
assert.ok(['chromium', 'firefox', 'webkit'].includes(engine));
console.log('ETF storage · ' + engine);
const browser = await ({chromium, firefox, webkit})[engine].launch(engine === 'chromium' ? {
  executablePath: process.env.CHROMIUM_PATH,
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND']} : {});
try {
  const context = await browser.newContext({serviceWorkers: 'block'});
  const origin = 'http://127.0.0.1:4173';
  const serve = route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/') return route.fulfill({contentType: 'text/html', body: '<!doctype html><title>ETF</title>'});
    const path = /^\/(old|next)\/(src\/[a-zA-Z0-9_/-]+\.js)$/.exec(url.pathname);
    if (!path) return route.abort();
    return route.fulfill({contentType: 'text/javascript', path: resolve(path[1] === 'old' ? old : '.', path[2])});
  };
  await context.route('**/*', serve);
  const tab = async (ctx = context) => {
    const page = await ctx.newPage();
    await page.goto(origin);
    return page;
  };
  const stale = await tab(), writer = await tab();
  const model = allocationPortfolio();
  model.positions.find(p => p.id === 'b').kind = 'etf';
  model.settings.allocationPlan = {kind: 'class', accountId: '', targets: [{id: 'cash', weight: 10000}]};
  const plan = {...halfPlan, kind: 'etf'};
  const original = await stale.evaluate(async model => {
    const {PortfolioStorage} = await import('/old/src/browser-portfolio-storage.js');
    window.store = new PortfolioStorage();
    await store.initialize();
    await store.save(model);
    window.legacy = await store.reload();
    await store.save(legacy, {bookingOperation: {kind: 'import', id: 'before-plan'}});
    return store.unverifiedBackup();
  }, model);
  assert.equal(original.schemaVersion, 1);
  assert.equal(typeof original.revision, 'number');
  assert.equal(JSON.parse(original.raw).version, 3);
  const protectedRecord = await writer.evaluate(async ({plan, original, probe}) => {
    if (probe) {
      const {openPortfolioDB, readUnverifiedRecord} = await import('/old/src/atomic-storage.js');
      const db = await openPortfolioDB();
      const data = JSON.parse(original.raw);
      const record = {...original, schemaVersion: 2, revision: {sequence: original.revision + 1},
        raw: JSON.stringify({...data, version: 10, etfBaseVersion: data.version, etfPlan: plan})};
      await new Promise((resolve, reject) => {
        const tx = db.transaction('records', 'readwrite');
        tx.objectStore('records').put(record, 'portfolio');
        tx.oncomplete = resolve;
        tx.onabort = reject;
      });
      return readUnverifiedRecord(db);
    }
    const {PortfolioStorage} = await import('/next/src/browser-portfolio-storage.js');
    window.store = new PortfolioStorage();
    const legacy = await store.initialize();
    const {simulateEtfAllocation} = await import('/next/src/etf-allocation.js');
    const {backup} = await import('/next/src/model.js');
    if (backup(legacy, {includeHistory: true}) !== original.raw) throw Error('legacy normalization');
    simulateEtfAllocation(legacy, plan, 20000n);
    window.peer = new PortfolioStorage();
    await peer.initialize();
    window.rejectChange = async (action, reason) => {
      const snapshot = async () => new Promise((resolve, reject) => {
        const req = store.db.transaction('records').objectStore('records').getAll();
        req.onsuccess = () => resolve(JSON.stringify(req.result));
        req.onerror = () => reject(req.error);
      });
      const before = await snapshot(), revision = store.revision;
      let failure;
      try { await action(); } catch (error) { failure = error; }
      if (!failure || !reason.test(failure.message) || await snapshot() !== before || store.revision !== revision)
        throw Error('Expected atomic refusal ' + reason + ', got ' + failure);
    };
    const save = (draft, confirmed = true) => store.saveETFPlan(draft, {confirmed, expectedRevision: store.revision});
    await rejectChange(() => save(plan, false), /bestätigen/);
    await rejectChange(() => save(null), /Kein ETF/);
    await rejectChange(() => save({...plan, targets: [plan.targets[0]]}), /100 %/);
    await rejectChange(() => save({...plan, targets: [{id: plan.targets[0].id, weight: 10000}]}), /Zielgewicht/);
    await rejectChange(() => save({...plan, budget: 20000}), /ETF-Planformat/);
    const put = IDBObjectStore.prototype.put;
    let snapshotWritten = false;
    IDBObjectStore.prototype.put = function(value, key) {
      const request = put.call(this, value, key);
      if (key === 'booking-undo/before-plan') snapshotWritten = true;
      if (key === 'portfolio') this.transaction.abort();
      return request;
    };
    try { await rejectChange(() => save(plan), /nicht gespeichert|abort/i); }
    finally { IDBObjectStore.prototype.put = put; }
    if (!snapshotWritten || JSON.stringify(await store.unverifiedBackup()) !== JSON.stringify(original)) throw Error('partial write');
    window.active = await store.saveETFPlan(plan, {confirmed: true, expectedRevision: store.revision});
    return store.unverifiedBackup();
  }, {plan, original, probe: process.argv.includes('--probe')});
  assert.equal(protectedRecord.schemaVersion, 2);
  assert.deepEqual(protectedRecord.revision, {sequence: original.revision + 1});
  const rejected = await stale.evaluate(async record => {
    const a = await import('/old/src/atomic-storage.js');
    const {safeImport} = await import('/old/src/model.js');
    const {db, revision} = store;
    const actions = {
      save: () => store.save(legacy),
      replace: () => store.save(legacy, {csvImport: null}),
      booking: () => store.save(legacy, {bookingOperation: {kind: 'edit', id: 'stale'}}),
      stage: () => store.stageCSVImport({id: 'old'}),
      checkpoint: () => store.replaceEthereumCheckpoint(revision, null, 'old'),
      reverse: () => store.reverseImportBatch('batch', revision, {kind: 'import-reversal', id: 'reverse'}),
      undo: () => store.undoBooking('old'),
      removal: () => store.removeItems({kind: 'position', ids: ['b']}, 'remove'),
      deleteAll: () => store.removeAll(),
      revert: () => store.revert(legacy),
      upgrade: () => a.upgradePortfolioHistory(db, revision),
      retire: () => a.retirePortfolioCredentials(db, revision),
      read: () => store.reload(),
      export: () => store.readForBackup(),
      import: () => safeImport(JSON.parse(record.raw), {migrate: true}),
      recovery: () => store.recoverFromBackup(legacy, record)
    };
    const failures = {};
    for (const [name, action] of Object.entries(actions)) {
      try { await action(); } catch (error) { failures[name] = error.message; }
      if (!failures[name] || JSON.stringify(await store.unverifiedBackup()) !== JSON.stringify(record)) throw Error(name);
    }
    return failures;
  }, protectedRecord);
  assert.match(rejected.recovery, /Versionskennung/);
  assert.match(rejected.checkpoint, /cursor-portfolio-changed/);
  assert.match(rejected.import, /unterstütztes/);
  for (const [name, reason] of Object.entries(rejected)) {
    if (!['recovery', 'checkpoint', 'import'].includes(name)) assert.match(reason, /Speicherrevision/, name);
  }
  const restart = await tab();
  const result = await restart.evaluate(async legacy => {
    const {PortfolioStorage} = await import('/old/src/browser-portfolio-storage.js');
    const storage = new PortfolioStorage(), errors = [];
    try { await storage.initialize(); } catch (e) { errors.push(e.message); }
    const record = await storage.unverifiedBackup();
    try { await storage.recoverFromBackup(legacy, record); } catch (e) { errors.push(e.message); }
    return {errors, record: await storage.unverifiedBackup()};
  }, model);
  assert.match(result.errors[0], /Speicherrevision/);
  assert.match(result.errors[1], /Versionskennung/);
  assert.deepEqual(result.record, protectedRecord);
  const {version, etfBaseVersion, etfPlan, ...financial} = JSON.parse(protectedRecord.raw);
  assert.equal(version, 10);
  assert.deepEqual(etfPlan, plan);
  assert.deepEqual({...financial, version: etfBaseVersion}, JSON.parse(original.raw));
  assert.deepEqual(protectedRecord.settings, original.settings);
  console.log('SW663 blocked', Object.keys(rejected).length, 'stale actions, startup and recovery');
  if (!process.argv.includes('--probe')) {
    // Read the wire record from the already open SW663 tab, before any
    // decoding or re-export by the new client. Both old write paths must fail.
    const verifySW663 = async (oldTab, sequence) => {
      const {before, blocked, recovery} = await oldTab.evaluate(async () => {
        const {safeImport} = await import('/old/src/model.js');
        const before = await store.unverifiedBackup();
        const bytes = JSON.stringify(before);
        const prior = window.prior ?? window.legacy;
        try { safeImport(JSON.parse(before.raw), {migrate: true}); throw Error('SW663 accepted backup'); }
        catch (e) {
          if (!/unterstütztes|CSV-Quellenbindungen|Bestandsnachweise/.test(e.message)) throw e;
        }
        let blocked = false, recovery = false;
        try { await store.save(prior); } catch (e) {
          blocked = /Speicherrevision/.test(e.message) && bytes === JSON.stringify(await store.unverifiedBackup());
        }
        if (blocked) {
          try { await store.recoverFromBackup(prior, before); } catch (e) {
            recovery = /Versionskennung/.test(e.message) && bytes === JSON.stringify(await store.unverifiedBackup());
          }
        }
        return {before, blocked, recovery};
      });
      assert.ok(blocked);
      assert.ok(recovery);
      assert.equal(before.schemaVersion, 2);
      assert.deepEqual(before.revision, {sequence});
      const data = JSON.parse(before.raw);
      assert.equal(data.version, 10);
      assert.deepEqual(before.settings.allocationPlan, data.settings.allocationPlan);
      return data;
    };
    await writer.exposeFunction('verifyOldReplacement', async () => {
      const data = await verifySW663(stale, 8);
      assert.equal(data.etfBaseVersion, 3);
      assert.equal(data.etfPlan, null);
      assert.deepEqual(data.settings.allocationPlan, original.settings.allocationPlan);
      assert.deepEqual(data.journalEntries, JSON.parse(original.raw).journalEntries);
      console.log('Legacy restore after removal: v10/3, schema 2, sequence 8, SW663 writes refused byte-identically');
    });
    const encrypted = await writer.evaluate(async ({plan, original}) => {
      const {modelETFPlan, backup, safeImport} = await import('/next/src/model.js');
      const {PortfolioStorage} = await import('/next/src/browser-portfolio-storage.js');
      const {createCompleteBackup, unpackCompleteBackup} = await import('/next/src/complete-backup.js');
      const vault = await import('/next/src/backup-vault.js');
      const same = (a, b) => {
        if (JSON.stringify(a) !== JSON.stringify(b)) throw Error('mismatch ' + JSON.stringify(a));
      };
      const check = async expected => {
        const record = await store.unverifiedBackup();
        same(record.schemaVersion, 2);
        same(record.revision, {sequence: store.revision});
        if (record.raw !== null) {
          same(JSON.parse(record.raw).version, 10);
          same(JSON.parse(record.raw).etfPlan, expected);
        }
      };
      await check(plan);
      await rejectChange(() => peer.saveETFPlan(plan, {confirmed: true, expectedRevision: peer.revision}), /anderen Tab/);
      await rejectChange(() => peer.save(active), /anderen Tab/);
      await rejectChange(() => store.revert(active), /IndexedDB/);
      await rejectChange(() => store.save(safeImport(JSON.parse(original.raw))), /zurückgestuft/);
      await rejectChange(() => store.recoverFromBackup(active, original), /verändert/);
      const changed = structuredClone(active);
      changed.etfPlans.clear();
      await rejectChange(() => store.save(changed), /ausdrücklich/);
      const snapshot = await store.readForBackup();
      same(modelETFPlan(snapshot.model), plan);
      const data = JSON.parse(backup(snapshot.model, {omitRetiredTotals: true}));
      data.importUndo = {version: 1, operation: snapshot.importUndo.operation, before: JSON.parse(snapshot.importUndo.raw)};
      same(data.importUndo.before.etfPlan, plan);
      const password = 'synthetic-offline-ETF';
      await vault.configureBackupPassword(password, password);
      const encrypted = JSON.parse(await vault.encryptWithBackupPassword(JSON.stringify(createCompleteBackup(data))));
      const unpacked = unpackCompleteBackup(JSON.parse(await vault.decryptPasswordBackup(encrypted, password)));
      same(unpacked.configuration, null);
      const restored = safeImport(unpacked.data, {migrate: true});
      const update = plan => store.saveETFPlan(plan, {confirmed: true, expectedRevision: store.revision});
      const scoped = {...plan, accountId: 'depot-2'};
      const scopedModel = await update(scoped);
      same(modelETFPlan(scopedModel), scoped);
      await rejectChange(() => store.removeItems({kind: 'account', ids: ['depot-2']}, 'delete'), /ETF-Plan|ETF-Zuordnung/);
      const removed = await update(null);
      same(modelETFPlan(removed), null);
      await check(null);
      await store.save(removed);
      await check(null);
      const oldBackup = safeImport(JSON.parse(original.raw));
      const replacement = await store.save(oldBackup, {confirmedRestore: true, csvImport: null,
        importUndo: {...data.importUndo, before: JSON.parse(original.raw)}});
      same(modelETFPlan(replacement), null);
      await check(null);
      await window.verifyOldReplacement();
      same(modelETFPlan(await store.undoBooking('before-plan')), null);
      await check(null);
      const options = {csvImport: null, importUndo: data.importUndo};
      await rejectChange(() => store.save(restored, options), /ausdrücklich/);
      const badUndo = structuredClone(data.importUndo);
      badUndo.before.etfPlan = null;
      await rejectChange(() => store.save(restored, {...options, confirmedRestore: true, importUndo: badUndo}), /ausdrücklich/);
      await store.save(restored, {...options, confirmedRestore: true});
      await check(plan);
      same(modelETFPlan(await store.undoBooking('before-plan')), plan);
      await check(plan);
      await store.stageCSVImport({id: 'csv'});
      await check(plan);
      await store.replaceEthereumCheckpoint(store.revision, null, 'synthetic');
      same(await store.readEthereumCheckpoint(), 'synthetic');
      await store.save(await store.reload(), {csvImport: {id: 'csv', state: 'committed'}});
      await check(plan);
      const saved = await store.unverifiedBackup();
      await rejectChange(() => store.recoverFromBackup(restored, saved, data.importUndo), /ausdrücklich/);
      await store.recoverFromBackup(restored, saved, data.importUndo, {confirmedRestore: true});
      await check(plan);
      const legacy = safeImport(JSON.parse(original.raw));
      await rejectChange(async () => store.recoverFromBackup(legacy, await store.unverifiedBackup()), /zurückgestuft/);
      await store.removeAll();
      await check(null);
      same((await store.unverifiedBackup()).raw, null);
      store.close();
      window.store = new PortfolioStorage();
      const empty = await store.initialize();
      same(modelETFPlan(empty), null);
      await store.save(empty);
      await check(null);
      await store.save(restored, {...options, confirmedRestore: true});
      await check(plan);
      await rejectChange(() => store.removeItems({kind: 'position', ids: ['b']}, 'target'), /ETF-Plan/);
      const current = await store.reload();
      current.accounts.push({...current.accounts[0], id: 'empty', name: 'Empty'});
      await store.save(current);
      await store.removeItems({kind: 'account', ids: ['empty']}, 'linked');
      await update(scoped);
      const undone = await store.undoBooking('linked');
      same(undone.accounts.at(-1).id, 'empty');
      same(modelETFPlan(undone), scoped);
      await check(scoped);
      const valid = await store.unverifiedBackup();
      const inject = value => new Promise((resolve, reject) => {
        const tx = store.db.transaction('records', 'readwrite');
        tx.objectStore('records').put(value, 'portfolio');
        tx.oncomplete = resolve;
        tx.onabort = reject;
      });
      for (const patch of [{revision: store.revision}, {revision: {sequence: 0}},
        {revision: {...valid.revision, extra: 1}}, {schemaVersion: 1, revision: store.revision},
        {schemaVersion: 3}, {raw: original.raw}]) {
        await inject({...valid, ...patch});
        await rejectChange(() => store.reload(), /Speicherrevision|beschädigt/);
        await rejectChange(() => store.save(undone), /Speicherrevision|beschädigt/);
      }
      await inject(valid);
      return {encrypted, password};
    }, {plan, original});
    const legacyResult = await restart.evaluate(async ({encrypted, password}) => {
      const {decryptPasswordBackup} = await import('/old/src/backup-vault.js');
      const {unpackCompleteBackup} = await import('/old/src/complete-backup.js');
      const {safeImport} = await import('/old/src/model.js');
      const {data} = unpackCompleteBackup(JSON.parse(await decryptPasswordBackup(encrypted, password)));
      return [data, data.importUndo.before].map(source => {
        try { safeImport(source, {migrate: true}); } catch (e) { return e.message; }
        return 'accepted';
      });
    }, encrypted);
    assert.equal(legacyResult.length, 2);
    for (const message of legacyResult) assert.match(message, /kein unterstütztes/);
    console.log('Protected activation, abort, CAS, restore, undo, deletion, checkpoint and SW663 encrypted rejection passed');

    const fresh = await browser.newContext({serviceWorkers: 'block'});
    await fresh.route('**/*', serve);
    const next = await tab(fresh), oldTab = await tab(fresh);
    const source = journal(), {view, bindings} = proposal(source);
    const observed = prepareHoldingUpdates(source, compareHoldingUpdates(source, view, bindings)).draft;
    observed.settings.allocationPlan = model.settings.allocationPlan;
    const target = {kind: 'etf', accountId: '', targets: [{id: 'security:isin:' + isin.toLowerCase(), weight: 10000}]};
    await oldTab.evaluate(async m => {
      const {PortfolioStorage} = await import('/old/src/browser-portfolio-storage.js');
      window.store = new PortfolioStorage();
      await store.initialize();
      await store.save(m);
      window.prior = await store.reload();
    }, observed);
    const checkW07 = (data, base, quantity, entries) => {
      assert.deepEqual([data.version, data.etfBaseVersion, data.observationBaseVersion], [10, 8, base]);
      assert.equal(data.positions[0].quantityExact, quantity);
      assert.deepEqual(data.settings.allocationPlan, observed.settings.allocationPlan);
      assert.deepEqual(data.etfPlan, target);
      assert.deepEqual(data.holdingObservations, observed.holdingObservations);
      assert.deepEqual(data.journalEntries, entries);
    };
    const initialJournal = JSON.parse(JSON.stringify(observed.journalEntries));
    assert.equal(initialJournal.length, 2);
    const initial = await oldTab.evaluate(() => store.unverifiedBackup());
    assert.equal(initial.schemaVersion, 1);
    assert.equal(initial.revision, 2);
    assert.deepEqual(JSON.parse(initial.raw).journalEntries, initialJournal);
    await next.exposeFunction('verifySW663', async (sequence, entries) => {
      const data = await verifySW663(oldTab, sequence);
      checkW07(data, sequence === 3 ? 3 : 6, sequence === 4 ? '12' : '10', entries ?? initialJournal);
      console.log('W07 raw v10/8/' + data.observationBaseVersion, 'schema 2, sequence', sequence,
        'journal entries', data.journalEntries.length, 'SW663 writes refused byte-identically');
    });
    const records = await next.evaluate(async ({target, text}) => {
      const {PortfolioStorage} = await import('/next/src/browser-portfolio-storage.js');
      const {inspectCSVBytes} = await import('/next/src/csv-intake.js');
      const {planBookingFileSelection} = await import('/next/src/shared-import.js');
      const {backup, safeImport} = await import('/next/src/model.js');
      const {createCompleteBackup, unpackCompleteBackup} = await import('/next/src/complete-backup.js');
      const store = new PortfolioStorage();
      await store.initialize();
      const before = JSON.parse((await store.unverifiedBackup()).raw);
      const m = await store.saveETFPlan(target, {confirmed: true, expectedRevision: store.revision});
      await window.verifySW663(3);
      const file = inspectCSVBytes(new TextEncoder().encode(text), {name: 'synthetic.csv'});
      const selection = planBookingFileSelection(m, [file], {accounts: {}, transfers: {}});
      if (selection.count !== 1 || selection.findings.length) throw Error('W07 import');
      const id = 'batch-w07';
      const tracked = JSON.parse(JSON.stringify(selection.draft.journalEntries));
      await store.save(selection.draft, {bookingOperation: {kind: 'import', id, count: 1}, trackImportBatch: true});
      const read = async (sequence, entries) => {
        await window.verifySW663(sequence, entries);
        const data = JSON.parse((await store.unverifiedBackup()).raw);
        const complete = unpackCompleteBackup(JSON.parse(JSON.stringify(createCompleteBackup(data)))).data;
        return [data, complete].map(raw => JSON.parse(backup(safeImport(raw, {migrate: true}))));
      };
      const imported = await read(4, tracked);
      await store.reverseImportBatch(id, store.revision, {kind: 'import-reversal', id: 'undo-w07'});
      const reversed = await read(5, before.journalEntries);
      return {before, tracked, imported, reversed, full: JSON.stringify(createCompleteBackup(reversed[1]))};
    }, {target, text: csv()});
    assert.equal(records.before.version, 8);
    assert.equal(records.tracked.length, initialJournal.length + 1);
    assert.deepEqual(records.tracked.filter(entry => initialJournal.some(row => row.id === entry.id)), initialJournal);
    for (const [rows, quantity] of [[records.imported, '12'], [records.reversed, '10']]) {
      for (const data of rows) {
        assert.deepEqual([data.version, data.etfBaseVersion, data.observationBaseVersion], [10, 8, 6]);
        assert.equal(data.positions[0].quantityExact, quantity);
        assert.deepEqual(data.settings.allocationPlan, observed.settings.allocationPlan);
        assert.deepEqual(data.etfPlan, target);
        assert.deepEqual(data.holdingObservations, observed.holdingObservations);
        assert.deepEqual(data.journalEntries, quantity === '12' ? records.tracked : initialJournal);
      }
    }
    // A separate IndexedDB starts at revision 1. Restore the two distinct
    // journal states through the confirmed production save path.
    const isolated = await browser.newContext({serviceWorkers: 'block'});
    await isolated.route('**/*', serve);
    const reader = await tab(isolated), destination = await tab(isolated);
    const blank = await reader.evaluate(async () => {
      const {PortfolioStorage} = await import('/old/src/browser-portfolio-storage.js');
      window.store = new PortfolioStorage();
      window.prior = await store.initialize();
      return store.unverifiedBackup();
    });
    assert.equal(blank.schemaVersion, 1);
    assert.equal(blank.revision, 1);
    assert.deepEqual(JSON.parse(blank.raw).journalEntries, []);
    for (const [sequence, payload, quantity, entries] of [
      [2, JSON.stringify(records.imported[0]), '12', records.tracked],
      [3, records.full, '10', initialJournal]
    ]) {
      await destination.evaluate(async text => {
        const {PortfolioStorage} = await import('/next/src/browser-portfolio-storage.js');
        const {safeImport} = await import('/next/src/model.js');
        const {unpackCompleteBackup} = await import('/next/src/complete-backup.js');
        const storage = new PortfolioStorage();
        await storage.initialize();
        const parsed = JSON.parse(text);
        const data = parsed.kind ? unpackCompleteBackup(parsed).data : parsed;
        await storage.save(safeImport(data, {migrate: true}), {confirmedRestore: true, csvImport: null});
        storage.close();
      }, payload);
      checkW07(await verifySW663(reader, sequence), 6, quantity, entries);
      console.log('W07 isolated restore', sequence === 2 ? 'JSON' : 'complete',
        'v10/8/6, schema 2, sequence', sequence, 'journal entries', entries.length, 'SW663 writes refused byte-identically');
    }
    console.log('W07 tracked CSV import and selective undo: v10/v8/v6, both plans and observations retained');

    // An explicit null CSV status is not permission to replace W07 evidence.
    const snapshot = () => reader.evaluate(async () => JSON.stringify(await store.unverifiedBackup()));
    const beforeLoss = await snapshot();
    await destination.evaluate(async () => {
      const {PortfolioStorage} = await import('/next/src/browser-portfolio-storage.js');
      const {backup, safeImport} = await import('/next/src/model.js');
      window.store = new PortfolioStorage();
      const current = await store.initialize();
      delete current.holdingObservations;
      const replacement = backup(current, {includeHistory: true});
      window.replaceEvidence = confirmedRestore => store.save(safeImport(JSON.parse(replacement)),
        {csvImport: null, confirmedRestore});
    });
    await assert.rejects(destination.evaluate(() => replaceEvidence(false)), /Bestandsnachweise würden verloren gehen/);
    assert.equal(await snapshot(), beforeLoss);
    assert.equal(await destination.evaluate(() => store.revision), 3);
    await destination.evaluate(async () => { await replaceEvidence(true); });
    const restored = await verifySW663(reader, 4);
    const expected = JSON.parse(JSON.parse(beforeLoss).raw);
    expected.etfBaseVersion = expected.observationBaseVersion;
    delete expected.observationBaseVersion;
    delete expected.holdingObservations;
    assert.deepEqual(restored, expected);
    console.log('W07 loss refused at unchanged revision 3, confirmed restore v10/6 at revision 4');

    // Exchange CSV carries neither protection nor a plan. Only the target supplies the marker.
    await destination.evaluate(async source => {
      const {blankModel, safeImport, modelETFPlan} = await import('/next/src/model.js');
      const {writeBookingCSV, previewBookingCSV} = await import('/next/src/booking-csv.js');
      const {inspectCSVBytes} = await import('/next/src/csv-intake.js');
      const text = writeBookingCSV(safeImport(source));
      const file = inspectCSVBytes(new TextEncoder().encode(text));
      await store.removeAll();
      const empty = await store.reload();
      const plain = previewBookingCSV(blankModel(), file.document).draft;
      const {draft, bookings} = previewBookingCSV(empty, file.document);
      if (modelETFPlan(plain) !== undefined || modelETFPlan(empty) !== null || modelETFPlan(draft) !== null ||
          writeBookingCSV(plain) !== text || writeBookingCSV(draft) !== text || !bookings) throw Error('CSV target protection');
      window.importExchange = protectedTarget => store.save(protectedTarget ? draft : plain, {csvImport: null,
        bookingOperation: {kind: 'import', id: 'exchange-w07', count: bookings}, trackImportBatch: false});
    }, records.imported[0]);
    const deleted = await snapshot();
    assert.deepEqual(JSON.parse(deleted).revision, {sequence: 5});
    assert.equal(JSON.parse(deleted).schemaVersion, 2);
    assert.equal(JSON.parse(deleted).raw, null);
    await assert.rejects(destination.evaluate(() => importExchange(false)), /zurückgestuft/);
    assert.equal(await snapshot(), deleted);
    assert.equal(await destination.evaluate(() => store.revision), 5);
    await destination.evaluate(() => importExchange(true));
    const exchanged = await verifySW663(reader, 6);
    assert.deepEqual([exchanged.etfBaseVersion, exchanged.observationBaseVersion, exchanged.etfPlan], [8, 6, null]);
    for (const field of ['positions', 'bookings', 'journalEntries', 'holdingObservations', 'csvSourceState']) {
      assert.deepEqual(exchanged[field], records.imported[0][field]);
    }
    console.log('CSV after deletion: downgrade refused at unchanged revision 5, protected v10/8/6 import at revision 6');
  }
} finally { await browser.close(); }
