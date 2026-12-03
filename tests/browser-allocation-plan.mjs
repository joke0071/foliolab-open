import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium, firefox, webkit} from 'playwright';
import {aid, bid, allocationOracle, allocationPortfolio, halfPlan} from './allocation-plan-fixture.mjs';

const base = process.env.ETF_SOURCE_BASE || 'http://127.0.0.1:4173/';
for (const engine of (process.env.ETF_SOURCE_ENGINES || 'chromium').split(',')) {
  const browser = await ({chromium, firefox, webkit}[engine]).launch({headless: true});
  const context = await browser.newContext({viewport: {width: 390, height: 850}, acceptDownloads: true});
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', dialog => dialog.accept());
  const go = async query => {
    await page.goto(new URL(query, base).href);
    // The load event can precede the app's asynchronous IndexedDB bootstrap.
    await page.locator('#appStartup[hidden]').waitFor({state: 'attached'});
  };
  const open = async () => {
    const summary = page.locator('#allocationPlan > summary');
    await summary.waitFor({state: 'visible'});
    await summary.press('Enter');
    await page.locator('#editAllocationPlan').waitFor();
  };
  const button = name => page.getByRole('button', {name, exact: true});
  const status = page.locator('#allocationSimulationStatus');
  const budget = page.getByRole('textbox', {name: 'Monatsbetrag in EUR'});
  const write = data => page.evaluate(async data => {
    const {PortfolioStorage} = await import('/src/browser-portfolio-storage.js');
    const store = new PortfolioStorage();
    try {
      const model = await store.initialize();
      if (data === null) model.settings.showSmall = false;
      await store.save(data ?? model);
    } finally {store.close();}
  }, data);
  const current = () => page.evaluate(async () => {
    const {openPortfolioDB, readPortfolioRecord} = await import('/src/atomic-storage.js');
    const {replayJournalQuantities} = await import('/src/transactions.js');
    const db = await openPortfolioDB();
    try {
      const record = await readPortfolioRecord(db);
      const model = JSON.parse(record.raw);
      return {revision: record.revision, plan: record.settings.allocationPlan, showSmall: record.settings.showSmall,
        positions: model.positions.map(p => [p.id, p.quantityExact, p.priceExact]),
        journal: model.journalEntries, bookings: model.bookings,
        fifo: [...replayJournalQuantities(model, {includeCosts: true}).costs.entries()]};
    } finally {db.close();}
  });
  const row = (panel, id) => page.locator('#' + panel + ' [data-target-id="' + id + '"]');
  const textMoney = value => String(value).replace('.', ',') + ',00';
  const assertPlan = async () => {
    await page.locator('#allocationPlanReport').filter({hasText: /Alle Konten.*Nenner .*1[.\s\u00a0]?000,00/}).waitFor();
    for (const oracle of allocationOracle.rows) {
      const visible = await row('allocationPlanReport', oracle.id).innerText();
      assert.match(visible, new RegExp(textMoney(oracle.value)));
      assert.ok(visible.includes(oracle.actual + ' %'));
      assert.ok(visible.includes('50 %'));
      assert.match(visible, oracle.id === aid ? /\+10 Prozentpunkte.*\+[€\s]*100,00/s : /[-−]10 Prozentpunkte.*[-−][€\s]*100,00/s);
    }
  };
  const simulate = async () => {
    await button('Monatsbetrag verteilen').press('Enter');
    const before = await current();
    assert.ok(before.journal.length);
    assert.ok(before.fifo.some(([, entry]) => entry.lots.length));
    for (const input of ['0', '125,75', '-1', '200']) {
      await budget.fill(input);
      if (input === '-1') assert.match(await status.innerText(), /Betrag ab 0/);
    }
    await status.filter({hasText: /Zugewiesen .*200,00.*Unverteilbarer Rest .*0,00/}).waitFor();
    assert.equal(await status.getAttribute('role'), 'status');
    assert.match(await status.innerText(), /B.*200,00/);
    for (const oracle of allocationOracle.rows) {
      const metrics = await row('allocationSimulationReport', oracle.id).locator('dd').allTextContents();
      assert.match(metrics[0], new RegExp(textMoney(oracle.value) + '.*' + oracle.actual + ' %'));
      assert.match(metrics[1], new RegExp(textMoney(oracle.deposit / 100n)));
      assert.match(metrics[2], new RegExp(textMoney(oracle.after) + '.*' + oracle.afterPercent + ' %'));
    }
    await budget.press('Escape');
    await budget.waitFor({state: 'hidden'});
    assert.equal(await page.evaluate(() => document.activeElement.id), 'openAllocationSimulation');
    assert.deepEqual(await current(), before, 'Simulation must never write the revision, bookings, positions or FIFO.');
    return before;
  };
  try {
    await go('');
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    await write(allocationPortfolio());
    await go('?page=positions');
    await open();
    await button('Zielplan anlegen').press('Enter');
    const type = page.getByLabel('Zielebene');
    assert.equal(await type.evaluate(el => el === document.activeElement), true);
    await type.press('ArrowDown');
    await type.press('Enter');
    if (await type.inputValue() !== 'instrument') {
      // Native select commit timing differs by headless engine.
      await type.selectOption('instrument');
    }
    const option = page.getByLabel('Ziel auswählen');
    const addWeight = async (id, value) => {
      await option.selectOption(id);
      await button('Ziel hinzufügen').press('Enter');
      await page.keyboard.type(value);
      assert.equal(await page.locator('[data-weight="' + id + '"]').inputValue(), value);
    };
    await addWeight(aid, '50');
    await button('Zielplan speichern').press('Enter');
    await page.getByRole('alert').filter({hasText: /zusammen 100 %/}).waitFor();
    await addWeight(bid, '50');
    await button('Zielplan speichern').press('Enter');
    await page.locator('#allocationPlanStatus').filter({hasText: 'Zielplan gespeichert.'}).waitFor();
    await assertPlan();
    assert.deepEqual((await current()).plan, halfPlan);
    const before = await simulate();

    await page.setViewportSize({width: 640, height: 850});
    await page.locator('#allocationPlan').evaluate(el => el.style.zoom = '2');
    await button('Monatsbetrag verteilen').press('Enter');
    await budget.fill('200');
    await status.filter({hasText: /Zugewiesen .*200,00/}).waitFor();
    const fits = await page.locator('#allocationPlan').evaluate(el => ({
      body: el.scrollWidth <= el.clientWidth + 1,
      controls: [...el.querySelectorAll('button, input')].every(control => !control.getClientRects().length ||
        control.getBoundingClientRect().right <= innerWidth + 1)
    }));
    assert.deepEqual(fits, {body: true, controls: true});
    await button('Simulation abbrechen').press('Enter');
    await page.locator('#allocationPlan').evaluate(el => el.style.zoom = '');
    await page.setViewportSize({width: 390, height: 850});
    assert.deepEqual(await current(), before);

    await go('?page=more#moreData');
    const download = page.waitForEvent('download');
    await page.locator('#exportBackup').press('Enter');
    const file = await download;
    const bytes = await readFile(await file.path());
    assert.deepEqual(JSON.parse(bytes).settings.allocationPlan, halfPlan);
    await go('?page=positions');
    await open();
    await button('Zielplan bearbeiten').press('Enter');
    await button('Zielplan entfernen').press('Enter');
    await page.locator('#allocationPlanStatus').filter({hasText: 'Zielplan entfernt.'}).waitFor();
    assert.equal((await current()).plan, null);
    await go('?page=more#moreData');
    await page.locator('#backupFile').setInputFiles({name: file.suggestedFilename(), mimeType: 'application/json', buffer: bytes});
    await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('wiederhergestellt'));
    await go('?page=positions');
    await open();
    assert.deepEqual((await current()).plan, halfPlan);
    await assertPlan();
    const restored = await simulate();
    assert.deepEqual({...restored, revision: before.revision}, before);

    await button('Zielplan bearbeiten').press('Enter');
    await page.locator('[data-weight="' + aid + '"]').fill('60');
    await page.locator('[data-weight="' + bid + '"]').fill('40');
    await write(null);
    await button('Zielplan speichern').press('Enter');
    await page.locator('#allocationPlanError').filter({hasText: /anderen Tab|Speicherstatus/}).waitFor();
    assert.equal((await current()).showSmall, false);
    assert.deepEqual((await current()).plan, halfPlan);

    const missing = allocationPortfolio();
    missing.settings.allocationPlan = halfPlan;
    const unvalued = missing.positions.find(p => p.id === 'b');
    Object.assign(unvalued, {price: 0, priceExact: '0', quoteSource: ''});
    await write(missing);
    await go('?page=positions');
    await open();
    await page.locator('#allocationPlanReport').filter({hasText: /B · Depot 2: Kurs fehlt/}).waitFor();
    assert.match(await page.locator('#allocationPlanReport').innerText(), /Gewichte und Abweichungen offen/);
    assert.equal(await button('Monatsbetrag verteilen').isVisible(), false);
    assert.doesNotMatch(await row('allocationPlanReport', aid).innerText(), /100 %/);
    assert.deepEqual(errors, []);
    console.log('AP48_Q04_PASS ' + engine + ' · 600/400 · 0/200 · restore · CAS · missing quote · keyboard · 200% zoom · revision and FIFO unchanged');
  } finally {await browser.close();}
}
