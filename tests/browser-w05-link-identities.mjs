import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {backup} from '../src/model.js';
import {identityFixture, password, plan} from './w05-backup-fixture.mjs';
import {launchWalletBrowser} from './w05-browser.mjs';

// Each reader uses its own complete module graph from local Git objects.
const readers = {
  sw664: '9fcd74691f635ac48e7e9b9590f0a08b395be5df',
  kernel: '442ecec890db40caaeff093f164dd915621cc32d',
  first: '0c34d704e38a7d328999c62f29dbe77bac25d2fc',
  native: 'd9247b2d05790f7ce5fa5af3bb25bfbf41cf1a13'
};
const {base, draft, links} = identityFixture();
const raw = model => backup({...model, etfPlans: new Map([[plan.accountId, plan.targets]])}, {includeHistory: true});
const browser = await launchWalletBrowser();
try {
  const origin = 'http://127.0.0.1:4173', unexpected = [];
  const context = await browser.newContext({serviceWorkers: 'block'});
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    const match = /^\/(next|sw664|kernel|first|native)\/(src\/[a-zA-Z0-9_/-]+\.js)$/.exec(url.pathname);
    if (url.origin !== origin || (!match && url.pathname !== '/')) {
      unexpected.push(url.href);
      return route.abort();
    }
    if (!match) return route.fulfill({contentType: 'text/html', body: '<!doctype html><title>W05</title>'});
    const [, version, file] = match;
    const source = version === 'next' ? {path: resolve(file)} : {
      body: execFileSync('git', ['show', readers[version] + ':' + file],
        {env: {...process.env, GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: ''}})
    };
    return route.fulfill({contentType: 'text/javascript', ...source});
  });
  const page = await context.newPage();
  await page.goto(origin);
  await page.evaluate(async ({before, after, links, password, versions}) => {
    const a = await import('/next/src/atomic-storage.js');
    const m = await import('/next/src/model.js');
    const v = await import('/next/src/backup-vault.js');
    const {equalJSON} = await import('/next/src/complete-backup.js');
    const old = await Promise.all(versions.map(async version => ({
      storage: await import('/' + version + '/src/atomic-storage.js'),
      complete: await import('/' + version + '/src/complete-backup.js')
    })));
    const same = (left, right) => {
      const x = JSON.stringify(left), y = JSON.stringify(right);
      if (x !== y) {
        let i = 0;
        while (x[i] === y[i]) i++;
        throw Error('Unexpected value at ' + i + ': ' + x.slice(i, i + 120) + ' vs ' + y.slice(i, i + 120));
      }
    };
    let db = await a.openPortfolioDB();
    await v.configureBackupPassword(password, password);
    const state = () => new Promise(resolve => {
      const store = db.transaction('records').objectStore('records'), keys = store.getAllKeys(), rows = store.getAll();
      rows.onsuccess = () => resolve(JSON.stringify([keys.result, rows.result], (_, x) => x instanceof Map ? [...x] : x));
    });
    const deny = async (fn, reason) => {
      const original = await state();
      let error;
      try { await fn(); } catch (e) { error = e; }
      if (!reason.test(error?.message)) throw Error('Expected ' + reason + ', got ' + error);
      same(await state(), original);
    };
    let r = await a.commitPortfolioRecord(db, {expectedRevision: null, raw: before, settings: m.defaultSettings(),
      confirmedRestore: true, csvImport: null});
    const prior = r.raw;
    const change = (link, expectedLink) => a.commitWalletLink(db, {expectedRevision: r.revision, confirmed: true,
      link, expectedLink, action: !expectedLink ? 'add' : link ? 'replace' : 'disconnect'});
    const seal = () => a.encryptLinkedPortfolioBackup(db, {expectedRevision: r.revision});
    const [eth, steth, link, sonic] = links;
    r = await change(eth);
    same(r.raw, prior);
    const native = old.at(-1).storage;
    same((await native.readPortfolioRecord(db)).walletLinks, [eth]);
    const oldFile = await native.encryptLinkedPortfolioBackup(db, {expectedRevision: r.revision});
    same((await a.openLinkedPortfolioBackup(oldFile, password)).walletLinks, [eth]);
    for (const extra of [steth, link, sonic]) {
      r = await change(extra);
      same(r.raw, prior);
      const text = await seal(), payload = await a.openLinkedPortfolioBackup(text, password);
      same([r.schemaVersion, payload.backupVersion, payload.walletLinks], [3, 2, [eth, extra]]);
      const expectedRevision = r.revision;
      for (const {storage, complete} of old) {
        const refused = /Speicherrevision|beschädigt|Wallet-Verknüpfung/;
        await deny(() => storage.readPortfolioRecord(db), refused);
        await deny(() => storage.commitPortfolioRecord(db, {expectedRevision, raw: prior, settings: r.settings}), refused);
        const expected = await storage.readUnverifiedRecord(db);
        await deny(() => storage.restoreDamagedRecord(db, {expected, raw: prior,
          settings: r.settings, confirmedRestore: true}), refused);
        if (storage.openLinkedPortfolioBackup) {
          await deny(() => storage.openLinkedPortfolioBackup(text, password), /Wallet-Verknüpfung/);
          await deny(() => storage.restoreLinkedPortfolioBackup(db, {text, password, expectedRevision,
            confirmedRestore: true}), /Wallet-Verknüpfung/);
        } else await deny(() => complete.unpackCompleteBackup(payload), /Backup|Sicherung|Version/);
      }
      r = await change(null, extra);
      same([r.raw, r.walletLinks], [prior, [eth]]);
    }

    r = await a.commitPortfolioRecord(db, {expectedRevision: r.revision, raw: after, settings: r.settings,
      csvImport: null, confirmedActive: true, bookingOperation: {kind: 'import', id: 'w07', count: 0}});
    const saved = r.raw, snapshot = (await a.readPortfolioBackupRecord(db)).importUndo;
    same(snapshot.raw, prior);
    same(JSON.parse(saved).version, 10);
    same(JSON.parse(saved).holdingObservations.map(x => x.instrument), links.map(l => l.instrument));
    for (const l of [steth, link, sonic]) r = await change(l);
    await deny(() => change({...link, address: link.address.toLowerCase()}, link), /unverändert/);
    await deny(() => change({...link, contract: steth.contract}, link), /Wallet/);
    await deny(() => change(null, {...link, address: link.address.toLowerCase()}), /stimmt nicht/);
    const next = {...link, address: '0x' + 'cD'.repeat(20)};
    r = await change(next, link);
    same([r.raw, r.walletLinks], [saved, [eth, steth, next, sonic]]);
    r = await change(null, next);
    same([r.raw, r.walletLinks], [saved, [eth, steth, sonic]]);
    r = await change(link);
    const all = [eth, steth, sonic, link];
    same([r.raw, r.walletLinks, (await a.readPortfolioBackupRecord(db)).importUndo], [saved, all, snapshot]);
    const plain = await a.readPlainPortfolioExport(db, {expectedRevision: r.revision, format: 'json'});
    same(plain.holdingObservations, JSON.parse(saved).holdingObservations);
    for (const key of ['walletLinks', 'freeNative', steth.contract, link.contract, eth.address])
      if (JSON.stringify(plain).includes(key)) throw Error('Link escaped');
    const text = await seal();
    r = await change(null, steth);
    r = await a.restoreLinkedPortfolioBackup(db, {text, password, expectedRevision: r.revision, confirmedRestore: true});
    db.close();
    db = await a.openPortfolioDB();
    r = await a.readPortfolioRecord(db);
    const restored = (await a.readPortfolioBackupRecord(db)).importUndo;
    // The existing restore reconstructs the operation in a different key
    // order. Compare all fields, but insist on exact current and prior bytes.
    same([r.raw, r.walletLinks, restored.raw], [saved, all, prior]);
    if (!equalJSON(restored, snapshot)) throw Error('Changed Undo metadata');
    r = await a.undoPortfolioBooking(db, {expectedRevision: r.revision, operationId: 'w07'});
    same([r.raw, r.walletLinks], [prior, all]);

    // Isolate ERC20. Neither ETH nor another link can mask a missed copy.
    for (const l of [eth, steth, sonic]) r = await change(null, l);
    const copy = JSON.parse(r.raw);
    copy.positions[0].notes = 'id:' + JSON.stringify({[link.address.toLowerCase()]: true}).replace('0x', '\\u0030x');
    r = await a.commitPortfolioRecord(db, {expectedRevision: r.revision, raw: JSON.stringify(copy), settings: r.settings});
    await deny(() => change(steth), /mehrdeutig/);
    await deny(() => change(null, link), /mehrdeutig/);
    await deny(() => change(next, link), /mehrdeutig/);
    await deny(seal, /mehrdeutig/);
    await deny(() => a.readPlainPortfolioExport(db, {expectedRevision: r.revision, format: 'json'}), /Klartext/);
  }, {before: raw(base), after: raw(draft), links, password, versions: Object.keys(readers)});
  assert.deepEqual(unexpected, []);
  console.log('PASS schema3/v2, four historical readers, W07/v10, CAS, encrypted restore/reopen/Undo, plain and nested copies');
} finally {
  await browser.close();
}
