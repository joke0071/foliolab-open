import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium, firefox, webkit} from 'playwright';
import {aid, bid, allocationPortfolio, halfPlan} from './allocation-plan-fixture.mjs';
import {backup, createAccount, createPosition} from '../src/model.js';
import {executeTransaction} from '../src/transactions.js';
import {prepareHoldingUpdates, compareHoldingUpdates} from '../src/setup-holdings.js';
import {journal, proposal} from './w07-fixture.mjs';
import {nativeFlatexCSV} from './flatex-native-fixture.mjs';

// Point only at a disposable test server serving this checkout, never at user data.
const base = new URL(process.env.ETF_SOURCE_BASE);
assert.equal(base.hostname, '127.0.0.1');
const engine = process.env.ETF_ENGINE ?? 'chromium';
assert.ok(['chromium', 'firefox', 'webkit'].includes(engine));
console.log('ETF plan · ' + engine);
const browser = await ({chromium, firefox, webkit})[engine].launch(engine === 'chromium' ? {
  executablePath: process.env.CHROMIUM_PATH,
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']} : {});
const errors = [], prompts = [];
const password = 'Synthetic-FolioLab-123';
const legacy = {kind: 'class', accountId: '', targets: [{id: 'cash', weight: 10000}]};
const plan = {...halfPlan, kind: 'etf'};
const model = allocationPortfolio();
model.settings.allocationPlan = legacy;
model.positions.find(p => p.id === 'b').kind = 'etf';
for (const [kind, type] of [['cash', 'checking'], ['crypto', 'wallet']]) {
  const providerId = model.providers[0].id;
  model.accounts.push(createAccount({id: kind, name: kind, providerId, type}, model));
  model.positions.push(createPosition({id: kind, name: kind, accountId: kind, providerId, kind,
    price: kind === 'cash' ? 1 : 100, symbol: kind === 'cash' ? 'EUR' : 'ABC'}, model));
  executeTransaction(model, {positionId: kind, date: '2026-11-27', quantity: '900',
    type: kind === 'cash' ? 'deposit' : 'deliver_in', unitPrice: '100'});
}
let accept = true;
const context = await browser.newContext({viewport: {width: 390, height: 844}});
context.setDefaultTimeout(9000);
await context.route('**/*', route => new URL(route.request().url()).origin === base.origin ? route.continue() : route.abort());
context.on('page', page => {
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', dialog => {
    prompts.push(dialog.message());
    return accept ? dialog.accept(dialog.type() === 'prompt' ? password : undefined) : dialog.dismiss();
  });
});
// Keep the real Drive backend and vault, intercept only its handoff. No Google API.
await context.addInitScript(() => {
  let drive;
  Object.defineProperty(window, 'FolioDriveBackup', {
    get: () => drive,
    set(value) {
      drive = value;
      const init = drive.init;
      drive.init = backend => { window.mockDrive = backend; return init(backend); };
    }
  });
});
const page = await context.newPage();
const go = async (path, tab = page) => {
  await tab.goto(new URL(path, base).href);
  await tab.locator('#appStartup[hidden]').waitFor({state: 'attached'});
};
const current = () => page.evaluate(async () => {
  const {openPortfolioDB, readPortfolioRecord} = await import('/src/atomic-storage.js');
  const db = await openPortfolioDB();
  try {
    const {schemaVersion, raw, revision, settings} = await readPortfolioRecord(db);
    return {schemaVersion, revision, settings, data: JSON.parse(raw)};
  } finally {db.close();}
});
const button = (name, tab = page) => tab.getByRole('button', {name, exact: true});
const choose = async (tab = page) => {
  await go('?page=positions', tab);
  await tab.locator('#allocationPlan > summary').press('Enter');
  const mode = tab.getByLabel('Plan auswählen');
  assert.equal(await mode.inputValue(), 'legacy');
  await mode.selectOption({label: 'Separater ETF-Plan'});
};
const weight = (id, tab = page) => tab.locator('[data-weight="' + id + '"]');
const scope = page.getByLabel('Geltungsbereich');
const report = page.locator('#allocationPlanReport');
const budget = page.locator('#allocationMonthlyBudget');
const summary = page.locator('#allocationSimulationStatus');
const values = id => page.locator('#allocationSimulationReport [data-target-id="' + id + '"] dd').allTextContents();
const status = text => page.locator('#allocationPlanStatus').filter({hasText: text}).waitFor();
const focus = async locator => assert.ok(await locator.evaluate(el => el === document.activeElement));
const enter = async () => {
  await button('ETF-Plan anlegen').press('Enter');
  await focus(scope);
  assert.match(await summary.innerText(), /Wähle ein Konto/);
  await scope.selectOption({label: 'Alle Konten'});
};
const save = async () => {
  await button('ETF-Plan speichern').press('Enter');
  await status('ETF-Plan gespeichert.');
  await focus(button('ETF-Plan bearbeiten'));
};
const restore = async (buffer, expected = /wiederhergestellt|übernommen/i) => {
  await page.locator('#backupFile').setInputFiles({name: 'synthetic.json', mimeType: 'application/json', buffer});
  await page.waitForFunction(() => !document.querySelector('#backupStatus').classList.contains('lab-loading'));
  if (expected) assert.match(await page.locator('#toast').innerText(), expected);
};
const download = async id => {
  const downloaded = page.waitForEvent('download');
  await page.locator('#' + id).click();
  return readFile(await (await downloaded).path());
};
let phase = 'startup';
try {
  await go('');
  phase = 'service-worker-controller';
  await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');
  phase = 'synthetic-storage';
  await page.evaluate(async data => {
    const {PortfolioStorage} = await import('/src/browser-portfolio-storage.js');
    const storage = new PortfolioStorage();
    try {await storage.initialize(); await storage.save(data);} finally {storage.close();}
  }, model);
  phase = 'offline';
  await context.setOffline(true);
  // Firefox interception can preempt the worker. Stop routing only once offline.
  let externalRequests = 0;
  context.on('request', request => {
    const url = new URL(request.url());
    if (/^https?:$/.test(url.protocol) && url.origin !== base.origin) externalRequests++;
  });
  await context.unrouteAll({behavior: 'wait'});
  phase = 'offline-plan-selection';
  await choose();
  phase = 'cache-and-initial-record';
  assert.ok(await page.evaluate(async () => Boolean(await caches.match('/src/etf-allocation.js'))));
  const initial = await current();
  assert.equal(initial.data.version, 3);
  assert.deepEqual(initial.settings.allocationPlan, legacy);
  phase = 'draft-and-simulation';
  await enter();
  assert.ok(await page.locator('#etfProtection').isVisible());
  assert.match(await page.locator('#etfProtection').innerText(), /Ältere App-Versionen/);
  assert.equal(await weight(aid).inputValue(), '');
  await weight(aid).fill('100');
  assert.match(await report.innerText(), /B .*Zielgewicht fehlt/);
  await weight(bid).fill('0');
  await budget.fill('0,01');
  assert.match((await values(aid))[2], /0,01/);
  assert.match((await values(bid))[1], /^0 %/);
  await scope.selectOption('depot-1');
  assert.equal(await weight(bid).count(), 0);
  assert.equal(await weight(aid).inputValue(), '');
  await weight(aid).fill('100');
  assert.match(await report.innerText(), /Depot 1.*550,00/);
  await scope.selectOption({label: 'Alle Konten'});
  await weight(aid).fill('50');
  await weight(bid).fill('50');
  await budget.fill('-1');
  assert.match(await summary.innerText(), /Betrag ab 0/);
  await budget.fill('200');
  assert.match(await report.innerText(), /Alle Konten.*1[.\s]?000,00/);
  assert.match(await summary.innerText(), /200,00.*Rest .*0,00/);
  for (const [id, before, percent, assigned] of [[aid, 600, 60, 0], [bid, 400, 40, 200]]) {
    const cells = await values(id);
    assert.match(cells[0], new RegExp(before + ',00.*' + percent + ' %'));
    assert.equal(cells[1], '50 %');
    assert.match(cells[2], new RegExp('^[€\\s]*' + assigned + ',00'));
    assert.match(cells[3], /600,00.*50 %/);
    assert.match(cells[4], /^0 Prozentpunkte.*0,00/);
  }
  await page.getByLabel('Budget für').selectOption('month');
  assert.equal(await page.getByLabel('Monatsbetrag in EUR').inputValue(), '200');
  phase = 'layout';
  for (const width of [320, 390, 1280]) for (const colorScheme of ['light', 'dark']) {
    await page.setViewportSize({width, height: 844});
    await page.emulateMedia({colorScheme});
    await page.waitForFunction(theme => document.documentElement.dataset.theme === theme, colorScheme);
    assert.deepEqual(await page.locator('#allocationPlan').evaluate(el => {
      const bad = [...el.querySelectorAll('button, input, select, li, dd, p'), el, document.documentElement]
        .filter(n => n.getClientRects().length && (n.scrollWidth > n.clientWidth + 1 ||
          n.getBoundingClientRect().right > innerWidth + 1 || n.getBoundingClientRect().left < -1));
      return bad.map(n => n.id || n.outerHTML.slice(0, 100));
    }), [], width + '/' + colorScheme);
  }
  phase = 'cancel';
  accept = false;
  await button('ETF-Plan speichern').press('Enter');
  assert.match(prompts.at(-1), /neue Datenformat.*Keine automatische Umstellung.*Ältere App-Versionen/);
  await focus(button('ETF-Plan speichern'));
  await budget.press('Escape');
  await focus(button('ETF-Budget verteilen'));
  await weight(aid).press('Escape');
  await focus(button('ETF-Plan anlegen'));
  assert.deepEqual(await current(), initial);
  console.log('Offline app, scope, zero/missing, cents, 600/400 + 200, six layouts and cancellation passed');
  phase = 'first-save';
  accept = true;
  await enter();
  await weight(aid).fill('50');
  await weight(bid).fill('50');
  await save();
  const first = await current();
  assert.equal(first.revision, initial.revision + 1);
  assert.equal(first.schemaVersion, 2);
  assert.deepEqual(first.data, {...initial.data, version: 10, etfBaseVersion: 3, etfPlan: plan});
  assert.deepEqual(first.settings, initial.settings);
  phase = 'edit-and-removal-conflict';
  const stale = await context.newPage();
  await choose(stale);
  await button('ETF-Plan bearbeiten', stale).click();
  await button('ETF-Budget verteilen').click();
  await budget.fill('200');
  assert.match((await values(bid))[2], /200,00/);
  await page.getByLabel('Plan auswählen').selectOption('legacy');
  assert.match(await report.innerText(), /Anlageklassen/);
  await page.getByLabel('Plan auswählen').selectOption('etf');
  assert.deepEqual(await current(), first);
  await button('ETF-Plan bearbeiten').click();
  await weight(aid).fill('40');
  await weight(bid).fill('60');
  await save();
  const edited = await current();
  assert.deepEqual(edited.data.etfPlan.targets.map(row => row.weight), [4000, 6000]);
  await button('ETF-Plan entfernen', stale).click();
  await stale.locator('#allocationPlanError').filter({hasText: /anderen Tab|Speicherstatus|geändert/}).waitFor();
  assert.deepEqual(await current(), edited);
  await stale.close();
  await button('ETF-Plan bearbeiten').click();
  accept = false;
  await button('ETF-Plan entfernen').click();
  assert.deepEqual(await current(), edited);
  accept = true;
  await button('ETF-Plan entfernen').click();
  await status('ETF-Plan entfernt.');
  const removed = await current();
  assert.equal(removed.data.version, 10);
  assert.equal(removed.data.etfPlan, null);
  assert.deepEqual(removed.data.settings.allocationPlan, legacy);
  console.log('Explicit activation, edit, conflicting removal and retained protection passed');
  phase = 'restore-and-missing-quote';
  await go('?page=more#moreData');
  const missing = structuredClone(model);
  Object.assign(missing.positions.find(p => p.id === 'b'), {price: 0, priceExact: '0', quoteSource: ''});
  await restore(Buffer.from(backup(missing)));
  assert.equal((await current()).data.version, 10);
  await choose();
  await enter();
  await weight(aid).fill('100');
  await weight(bid).fill('0');
  await budget.fill('20');
  assert.match(await report.innerText(), /B · Depot 2: Kurs fehlt/);
  assert.match(await summary.innerText(), /Unverteilt .*20,00/);
  assert.deepEqual(await values(aid), []);
  phase = 'journal-and-backups';
  const source = journal(), {view, bindings} = proposal(source);
  const observed = prepareHoldingUpdates(source, compareHoldingUpdates(source, view, bindings)).draft;
  observed.settings.allocationPlan = legacy;
  await go('?page=more#moreData');
  await restore(Buffer.from(backup(observed)));
  await choose();
  await enter();
  await page.locator('[data-weight]').fill('100');
  await save();
  const saved = await current();
  assert.equal(saved.data.etfBaseVersion, 8);
  assert.deepEqual(saved.data.holdingObservations, observed.holdingObservations);
  assert.deepEqual(saved.data.journalEntries, JSON.parse(JSON.stringify(observed.journalEntries)));
  assert.equal(saved.data.positions[0].quantityExact, '10');
  assert.match(await report.innerText(), /600,00/);
  await go('?page=more#moreData');
  const plain = await download('exportBackup');
  assert.deepEqual(JSON.parse(plain).etfPlan, saved.data.etfPlan);
  accept = false;
  await restore(plain, null);
  assert.deepEqual(await current(), saved);
  accept = true;
  await restore(Buffer.from(backup(model)), /Entferne zuerst ausdrücklich/);
  assert.deepEqual(await current(), saved);
  await restore(plain);
  assert.deepEqual((await current()).data, saved.data);
  await page.locator('#backupPasswordSetup > summary').click();
  await page.locator('#backupPassword').fill(password);
  await page.locator('#backupPasswordConfirm').fill(password);
  await page.locator('#saveBackupPassword').click();
  await page.locator('#fullBackupIncludeSettings').check();
  const encrypted = await download('exportEncryptedBackup');
  assert.equal(JSON.parse(encrypted).format, 'foliolab-open-encrypted-v2');
  await restore(encrypted);
  const reopened = await current();
  assert.equal(reopened.revision, saved.revision + 2);
  assert.deepEqual(reopened.data, saved.data);
  phase = 'mock-drive';
  const driveRestore = () => page.evaluate(async ({text, password}) => {
    const backend = window.mockDrive;
    const envelope = JSON.parse(text);
    const payload = JSON.parse(await backend.decryptPasswordBackup(envelope, password));
    const {data, configuration} = await backend.unpackCompleteBackup(payload, text, password);
    if (!configuration) throw Error('Expected complete backup');
    return backend.restoreData(backend.validateData(data, {strict: true}), configuration);
  }, {text: encrypted.toString('utf8'), password});
  accept = false;
  await assert.rejects(driveRestore, /Wiederherstellung abgebrochen/);
  assert.match(prompts.at(-1), /Drive-Backup.*ETF-Plan/);
  assert.deepEqual(await current(), reopened);
  accept = true;
  await driveRestore();
  const driven = await current();
  assert.equal(driven.revision, reopened.revision + 1);
  assert.deepEqual(driven.data, saved.data);
  console.log('Missing quote, W07 projected holdings, journal, JSON, encrypted complete restore and mock Drive passed');

  phase = 'delete-import-undo';
  // Do not reload between removal and the regular import. This checks app.js's live model.
  await page.setViewportSize({width: 390, height: 844});
  await page.locator('#sectionParent').click();
  await page.evaluate(async () => {
    const {PortfolioStorage} = await import('/src/browser-portfolio-storage.js');
    const original = PortfolioStorage.prototype.save;
    window.writes = [];
    PortfolioStorage.prototype.save = function (model, options) {
      writes.push({restore: Object.hasOwn(options, 'confirmedRestore'), booking: options.bookingOperation?.kind});
      return original.call(this, model, options);
    };
  });
  await page.locator('#deleteAll').click();
  await page.locator('#toast').filter({hasText: /Migrationskopien gelöscht/}).waitFor();
  const empty = await current();
  assert.equal(empty.schemaVersion, 2);
  assert.equal(empty.data, null);
  await page.locator('#mobileNav [data-page="bookings"]').click();
  const picker = page.waitForEvent('filechooser');
  await page.locator('#openCSVImport').click();
  await (await picker).setFiles({name: 'Kontoumsätze.csv', mimeType: 'text/csv',
    buffer: Buffer.from(nativeFlatexCSV('account', [{4: 'Einzahlung Girokonto', 5: 'TEST', 6: '25'}]))});
  await button('Importieren').click();
  await page.locator('#editDialog').waitFor({state: 'hidden'});
  const imported = await current();
  assert.deepEqual(await page.evaluate(() => writes), [{restore: false, booking: 'import'}]);
  assert.equal(imported.revision, empty.revision + 1);
  assert.equal(imported.data.version, 10);
  assert.equal(imported.data.etfPlan, null);
  assert.equal(imported.data.positions[0].quantityExact, '25');
  await page.locator('#undoBookingAction').click();
  await page.locator('#undoBookingAction').waitFor({state: 'hidden'});
  const undone = await current();
  assert.equal(undone.data.version, 10);
  assert.equal(undone.data.positions.length, 0);
  assert.equal(undone.revision, imported.revision + 1);
  assert.equal(externalRequests, 0);
  assert.deepEqual(errors, []);
  console.log('Protected delete-all, regular booking CSV and undo passed');
} catch (error) {
  console.error('ETF plan failed', {
    engine, phase, pageClosed: page.isClosed(),
    pageErrorCount: errors.length, dialogCount: prompts.length
  });
  throw error;
} finally {await browser.close();}
