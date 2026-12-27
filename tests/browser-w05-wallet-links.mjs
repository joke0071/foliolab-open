import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {blankModel, backup, createPosition} from '../src/model.js';
import {setArchivePresentation} from '../src/booking-history.js';
import {ethereumBridgeFixture} from './kraken-ethereum-bridge-fixture.mjs';
import {prepareKrakenEthereumBridge} from '../src/kraken-ethereum-bridge.js';
import {previewKrakenImport, confirmKrakenImport} from '../src/kraken-import.js';
import {prepareHoldings, compareHoldingUpdates, prepareHoldingUpdates} from '../src/setup-holdings.js';
import {journal, proposal, csv, isin, token} from './w07-fixture.mjs';

// No server or network. Serve every old dependency directly from the exact
// SW664 commit, including the complete storage controller and recovery code.
const sw664 = '9fcd74691f635ac48e7e9b9590f0a08b395be5df';
const origin = 'http://127.0.0.1:4173';
const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH,
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND']});
try {
  const context = await browser.newContext({serviceWorkers: 'block'});
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/') return route.fulfill({contentType: 'text/html', body: '<!doctype html><title>W05</title>'});
    const module = /^\/(sw664|next)\/(src\/[a-zA-Z0-9_/-]+\.js)$/.exec(url.pathname);
    if (!module) return route.abort();
    const source = module[1] === 'sw664' ? {body: execFileSync('git', ['show', sw664 + ':' + module[2]])}
      : {path: resolve(module[2])};
    return route.fulfill({contentType: 'text/javascript', ...source});
  });
  const old = await context.newPage(), writer = await context.newPage();
  await Promise.all([old.goto(origin), writer.goto(origin)]);
  const model = journal();
  const setup = prepareHoldings(blankModel(), {date: '2025-01-02', rows: [
    {...token, symbol: 'ETH', name: 'Ethereum'}, {...token, symbol: 'SOL', name: 'Solana', network: 'Solana'}
  ]}).draft;
  for (const key of ['providers', 'accounts', 'positions', 'openingPositions']) model[key].push(...setup[key]);
  const {view, bindings} = proposal(model, [{}, {index: 1, quantity: '2'}]);
  const observed = prepareHoldingUpdates(model, compareHoldingUpdates(model, view, bindings)).draft;
  const plan = {kind: 'etf', accountId: '', targets: [{id: 'security:isin:' + isin.toLowerCase(), weight: 10000}]};
  const original = await old.evaluate(async model => {
    const {PortfolioStorage} = await import('/sw664/src/browser-portfolio-storage.js');
    window.legacy = new PortfolioStorage();
    await legacy.initialize();
    await legacy.save(model);
    window.draft = await legacy.reload();
    return legacy.unverifiedBackup();
  }, model);
  assert.equal(original.schemaVersion, 1);
  assert.equal(JSON.parse(original.raw).version, 7);

  const checkOld = async () => old.evaluate(async () => {
    const a = await import('/sw664/src/atomic-storage.js');
    const {PortfolioStorage} = await import('/sw664/src/browser-portfolio-storage.js');
    const {db} = legacy, record = await a.readUnverifiedRecord(db);
    const expectedRevision = record.revision.sequence;
    const recoveryJSON = JSON.stringify(await legacy.unverifiedBackup(), null, 2);
    for (const link of record.walletLinks.values()) {
      if (recoveryJSON.includes(link.address)) throw Error('SW664 raw recovery exposed a link');
    }
    const all = () => new Promise(resolve => {
      const req = db.transaction('records').objectStore('records').getAll();
      req.onsuccess = () => resolve(JSON.stringify(req.result, (_, v) => v instanceof Map ? [...v] : v));
    });
    const before = await all();
    const actions = [
      () => new PortfolioStorage().initialize(), () => legacy.reload(), () => legacy.save(draft),
      () => legacy.removeAll(), () => legacy.revert(draft), () => legacy.stageCSVImport({id: 'old'}),
      () => a.commitPortfolioRecord(db, {expectedRevision, raw: JSON.stringify(draft)}),
      () => a.undoPortfolioBooking(db, {expectedRevision, operationId: 'compatible'}),
      () => a.commitETFPlan(db, {expectedRevision, plan: null, confirmed: true}),
      () => a.restoreDamagedRecord(db, {expected: record, raw: record.raw?.startsWith('{damaged') ? JSON.stringify(draft) : record.raw,
        settings: record.settings, confirmedRestore: true})
    ];
    for (const action of actions) {
      let failure;
      try { await action(); } catch (e) { failure = e; }
      if (!/Speicherrevision/.test(failure?.message) || before !== await all()) throw Error(action + ' ' + failure);
    }
    return actions.length;
  });
  const initial = await writer.evaluate(async ({original, model}) => {
    const {PortfolioStorage} = await import('/next/src/browser-portfolio-storage.js');
    window.a = await import('/next/src/atomic-storage.js');
    window.m = await import('/next/src/model.js');
    window.store = new PortfolioStorage();
    window.peer = new PortfolioStorage();
    window.initial = await store.initialize();
    window.raw = () => a.readUnverifiedRecord(store.db);
    window.same = (left, right) => {
      if (JSON.stringify(left) !== JSON.stringify(right)) throw Error('Mismatch: ' + JSON.stringify(left)?.slice(0, 100));
    };
    window.reject = async (action, reason) => {
      const snapshot = () => new Promise(resolve => {
        const req = store.db.transaction('records').objectStore('records').getAll();
        req.onsuccess = () => resolve(JSON.stringify(req.result, (_, v) => v instanceof Map ? [...v] : v));
      });
      const before = await snapshot(), rev = store.revision;
      let error;
      try { await action(); } catch (e) { error = e; }
      if (!error || !reason.test(error.message) || before !== await snapshot() || store.revision !== rev)
        throw Error('Expected atomic refusal ' + reason + ', got ' + error);
    };
    window.linkFor = (p, network) => ({positionId: p.id, accountId: p.accountId, providerId: p.providerId,
      coinId: p.coinId, network, instrument: JSON.stringify([p.symbol, network]),
      ...network === 'ethereum' ? {chain: 'evm', chainId: 1, address: '0x' + 'ab'.repeat(20)}
        : {chain: 'sol', address: 'A'.repeat(32)}});
    window.link = linkFor(initial.positions[1], 'ethereum');
    window.confirmLink = () => ({confirmed: true, expectedRevision: store.revision});
    same(await raw(), original);
    m.validateWalletLinks(initial, [link]);
    await store.readForBackup();
    await store.reload();
    same(await raw(), original);
    await reject(() => store.saveWalletLink(link, {...confirmLink(), confirmed: false}), /bestätigen/);
    await reject(() => store.saveWalletLink({...link, providerId: 'wrong'}, confirmLink()), /Wallet/);
    // The older of two active pre-states has no position. Neither may be lost.
    await store.save(m.blankModel());
    await store.save(model, {bookingOperation: {id: 'missing', kind: 'import'}});
    await store.save(model, {bookingOperation: {id: 'other', kind: 'edit'}});
    await reject(() => store.saveWalletLink(link, confirmLink()), /Wallet/);
    await store.save(initial);
    await store.save(initial, {bookingOperation: {kind: 'import', id: 'compatible'}});
    await peer.initialize();
    const before = await raw();
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      const request = put.call(this, value, key);
      if (key === 'portfolio') this.transaction.abort();
      return request;
    };
    try { await reject(() => store.saveWalletLink(link, confirmLink()), /nicht gespeichert|abort/i); }
    finally { IDBObjectStore.prototype.put = put; }
    const linked = await store.saveWalletLink(link, confirmLink());
    const record = await raw();
    same(record.raw, before.raw);
    same(m.backup(linked, {includeHistory: true}), before.raw);
    same(record.revision, {sequence: before.revision + 1, linkCount: 1});
    same(record.bookingUndo.revision, store.revision);
    same([...record.walletLinks.values()], [link]);
    same((await a.readPortfolioRecord(store.db)).revision, store.revision);
    await reject(() => store.saveWalletLink(link, confirmLink()), /Wallet/);
    await reject(() => peer.save(initial), /anderen Tab/);
    await reject(() => peer.saveWalletLink(linkFor(initial.positions[2], 'solana'),
      {confirmed: true, expectedRevision: peer.revision}), /anderen Tab/);
    await reject(() => store.revert(initial), /IndexedDB/);
    await reject(() => store.unverifiedBackup(), /Wallet/);
    return record;
  }, {original, model});
  assert.equal(initial.schemaVersion, 3);
  assert.equal(initial.raw, original.raw);
  assert.equal(await checkOld(), 10);
  console.log('v7 unchanged, exact SW664 refused 10 actions, incompatible multi-level Undo and stale CAS rejected');

  const result = await writer.evaluate(async ({observed, plan, text}) => {
    const {inspectCSVBytes} = await import('/next/src/csv-intake.js');
    const {planBookingFileSelection} = await import('/next/src/shared-import.js');
    const {createCompleteBackup} = await import('/next/src/complete-backup.js');
    await store.undoBooking('compatible');
    await store.save(observed);
    same(JSON.parse((await raw()).raw).version, 8);
    await reject(() => store.save(initial, {csvImport: null}), /Bestandsnachweise/);
    const changed = structuredClone(initial);
    changed.positions[1].notes = 'Netzwerk: Polygon';
    await reject(() => store.save(changed, {confirmedRestore: true, csvImport: null}), /Wallet/);
    await reject(() => store.save(observed, {confirmedRestore: true, csvImport: null,
      importUndo: {version: 1, operation: {kind: 'import', id: 'bad', createdAt: Date.now()},
        before: JSON.parse(m.backup(changed))}}), /Wallet/);
    const extra = structuredClone(observed);
    extra.accounts.push({...extra.accounts[0], id: 'empty', name: 'Empty'});
    await store.save(extra);
    await store.removeItems({kind: 'account', ids: ['empty']}, 'linked-removal');
    const active = await store.saveETFPlan(plan, confirmLink());
    const previous = await raw();
    const sol = linkFor(active.positions[2], 'solana');
    await store.saveWalletLink(sol, confirmLink());
    same((await raw()).raw, previous.raw);
    window.links = [link, sol];
    window.check = async () => {
      const record = await raw();
      same(record.schemaVersion, 3);
      same(record.revision, {sequence: store.revision, linkCount: 2});
      same([...record.walletLinks.values()], links);
      const data = JSON.parse(record.raw);
      same([data.version, data.etfBaseVersion, data.etfPlan], [10, 8, plan]);
      same(data.holdingObservations, observed.holdingObservations);
      same(data.openingPositions, initial.openingPositions);
      same(data.positions[1].managementSource, 'transactions');
      same(data.positions[1].wallet, null);
      const snapshot = await store.readForBackup();
      for (const output of [record.raw, m.backup(snapshot.model), JSON.stringify(snapshot),
        JSON.stringify(await a.readPortfolioBackupRecord(store.db)),
        JSON.stringify(createCompleteBackup(snapshot.model))]) {
        if (links.some(l => output.includes(l.address)) || output.includes('walletLinks')) throw Error('metadata escaped');
      }
      return data;
    };
    await check();
    const restored = await store.undoBooking('linked-removal');
    same(restored.accounts.at(-1).id, 'empty');
    await check();
    await store.save(active);
    await reject(() => store.removeItems({kind: 'position', ids: [sol.positionId]}, 'drop-linked'), /Wallet/);
    const file = inspectCSVBytes(new TextEncoder().encode(text), {name: 'synthetic.csv'});
    const selection = planBookingFileSelection(active, [file], {accounts: {}, transfers: {}});
    same(selection.count, 1);
    const id = 'batch';
    await store.stageCSVImport({id});
    await check();
    await store.save(selection.draft, {csvImport: {id, state: 'committed'},
      bookingOperation: {kind: 'import', id, count: 1}, trackImportBatch: true});
    const imported = await check();
    const {importUndo} = await store.readForBackup();
    await store.reverseImportBatch(id, store.revision, {kind: 'import-reversal', id: 'reverse'});
    const reversed = await check();
    await store.undoBooking('reverse');
    await check();
    await store.save(m.safeImport(imported), {confirmedRestore: true, csvImport: null,
      importUndo: {version: 1, operation: importUndo.operation, before: JSON.parse(importUndo.raw)}});
    await check();
    await store.undoBooking(id);
    const undone = await check();
    await store.reload();
    await check();
    return [imported, reversed, undone].map(data => [data.observationBaseVersion, data.positions[0].quantityExact]);
  }, {observed, plan, text: csv()});
  assert.deepEqual(result, [[6, '12'], [6, '10'], [3, '10']]);
  assert.equal(await checkOld(), 10);
  console.log('W07, ETF, second link, CSV, selective and full Undo, restore and SW664 refusal passed');
  await writer.exposeFunction('checkDamagedSW664', () => checkOld());
  await writer.evaluate(async () => {
    const inject = (record, key = 'portfolio') => new Promise((resolve, reject) => {
      const tx = store.db.transaction('records', 'readwrite');
      tx.objectStore('records').put(record, key);
      tx.oncomplete = resolve;
      tx.onabort = reject;
    });
    const good = await raw();
    const model = await store.reload();
    for (const patch of [{revision: store.revision}, {revision: {sequence: store.revision}}, {walletLinks: []},
      {walletLinks: new Map([['wrong', link], [links[1].positionId, links[1]]])},
      {walletLinks: new Map(links.map(l => [l.positionId, {...l, network: 'bitcoin'}]))},
      {walletLinks: new Map()}, {etfProtected: false}, {schemaVersion: 2}, {raw: '{damaged'}]) {
      const bad = {...good, ...patch};
      await inject(bad);
      if (patch.raw) same(await window.checkDamagedSW664(), 10);
      await reject(() => store.reload(), /Speicherrevision|beschädigt/);
      await reject(() => store.save(model), /Speicherrevision|beschädigt/);
      await reject(() => store.recoverFromBackup(model, bad, undefined, {confirmedRestore: true}), /Wallet/);
    }
    await inject(good);
    await store.save(model, {bookingOperation: {id: 'bad', kind: 'import'}});
    await inject({id: 'bad', raw: JSON.stringify({...JSON.parse(good.raw), walletLinks: links})}, 'booking-undo/bad');
    await reject(() => store.readForBackup(), /Wallet/);
    const incompatible = JSON.parse(good.raw);
    incompatible.positions[2].notes = 'Netzwerk: Bitcoin';
    await inject({id: 'bad', raw: JSON.stringify(incompatible)}, 'booking-undo/bad');
    await reject(() => store.save(model), /Wallet/);
    await reject(() => store.undoBooking('bad'), /Wallet/);
    await reject(() => store.saveETFPlan(null, confirmLink()), /Wallet/);
    await reject(() => store.stageCSVImport({id: 'new'}), /Wallet/);
    await inject({id: 'bad', raw: good.raw}, 'booking-undo/bad');
    await store.undoBooking('bad');
    await store.removeAll();
    const deleted = await raw();
    same(deleted.schemaVersion, 3);
    same(deleted.walletLinks.size, 0);
    same(deleted.raw, null);
    same(m.modelETFPlan(await store.reload()), null);
    await store.save(await store.reload());
    same((await raw()).walletLinks.size, 0);
    same(JSON.parse((await raw()).raw).version, 10);
  });
  assert.equal(await checkOld(), 10);
  console.log('Malformed protection, damaged recovery, tampered Undo and post-delete SW664 writes refused');

  // Exercise old economic versions without introducing a setup envelope.
  // Include a legacy receipt that validates against position.wallet and a
  // separate 24-decimal NEAR balance, even when adding another ETH link.
  const archived = journal();
  setArchivePresentation(archived, {bookingIds: [archived.bookings[0].id]});
  const f = ethereumBridgeFixture();
  const ethereumBridge = prepareKrakenEthereumBridge(f.m, f.group, f.proofInput);
  const options = {ethereumBridge, openingConfirmed: true};
  const {baseline} = previewKrakenImport(f.m, [f.text], f.assignments, options);
  const bridge = confirmKrakenImport(f.m, [f.text], f.assignments, {...options, baseline, confirmed: true});
  const sources = [journal(), archived, bridge, {...journal(), version: 6, csvSourceState: {version: 1, bindings: [], links: []}}];
  for (const source of sources) {
    source.providers.push(...setup.providers);
    source.accounts.push(...setup.accounts);
    const {providerId, accountId} = setup.positions[0];
    source.positions.push({...setup.positions[0], quantity: 0, quantityExact: '0'});
    const near = createPosition({providerId, accountId, name: 'Synthetic', kind: 'crypto', symbol: 'NEAR',
      quantityExact: '1.000000000000000000000001', price: 1,
      wallet: {enabled: true, chain: 'near', address: 'synthetic.test'}}, source);
    source.positions.push(near);
    source.openingPositions.push({positionId: near.id, source: 'observed-opening', asOf: null,
      costBasisExact: null, realizedPnLExact: null, quantityExact: near.quantityExact});
  }
  const bases = sources.map(source => JSON.parse(backup(source, {includeHistory: true})));
  assert.deepEqual(bases.map(d => d.version), [3, 4, 5, 6]);
  const examples = [...bases, ...bases.map(data => ({...data, version: 10, etfBaseVersion: data.version,
    etfPlan: data.version === 5 ? null : plan}))];
  const count = await writer.evaluate(async examples => {
    for (const [i, data] of examples.entries()) {
      const db = await a.openPortfolioDB({open: (name, version) => indexedDB.open(name + '-' + i, version)});
      try {
        const original = await a.commitPortfolioRecord(db, {expectedRevision: null, raw: JSON.stringify(data),
          settings: data.settings, confirmedRestore: true, csvImport: null});
        same(original.schemaVersion, data.version === 10 ? 2 : 1);
        const activated = await a.commitWalletLink(db, {link, expectedRevision: original.revision, confirmed: true});
        same(activated.raw, original.raw);
        const read = await a.readPortfolioRecord(db);
        same(read.walletLinks, [link]);
        same(read.raw, original.raw);
        same(JSON.parse(read.raw).positions.at(-1).quantityExact, '1.000000000000000000000001');
        if ((data.etfBaseVersion ?? data.version) === 5)
          same(JSON.parse(read.raw).journalEntries[0].krakenEthereumBridge, data.journalEntries[0].krakenEthereumBridge);
      } finally { db.close(); }
    }
    return examples.length;
  }, examples);
  assert.equal(count, 8);
  console.log('v3–6 and v10/3–6 byte-identical across activation, legacy ETH proof and NEAR precision retained');
} finally {
  await browser.close();
}
