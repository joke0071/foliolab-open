import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

const root = new URL('../', import.meta.url);
const origin = 'https://card30-preview.invalid';
const index = await readFile(new URL('index.html', root), 'utf8');
const header = index.match(/<section id="overviewModes"[\s\S]*?<\/section>/)?.[0];
const details = index.match(/<dialog id="marketSheet"[\s\S]*?<\/dialog>/)?.[0];
assert.ok(header && details, 'Existing market header and dialog markup must be present');

const html = `<!doctype html><html lang="de"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Karte 30 · Synthetische Testvorschau</title><link rel="stylesheet" href="/styles.css">
<header id="mobileHeader" data-section="dashboard"><div id="mobilePortfolioHead">
<h1>Synthetische Testvorschau</h1>${header}<div id="allocationLegend"></div>
</div></header>${details}</html>`;

const source = 'CNN · synthetische Testdaten';
const sourceUrl = 'https://www.cnn.com/markets/fear-and-greed';
const now = Date.parse('2026-12-05T12:00:00Z');
const observation = (id, provider, series, value, observed) => ({
  id, provider, series, value, observed, fetched: new Date(now).toISOString(), expires: now + 3600000,
  range: {low: 0, high: 100},
});
const rows = [
  {...observation('usMood', 'fred', 'SP500:foliolab-mood-v1', 66, '2026-12-04'), momentum: .042, volatility: .118},
  observation('fng', 'alternative-me', 'crypto-fng', 31, '2026-12-05'),
  observation('cnnTest', 'synthetic', 'cnn-fixture', 0, '2026-12-03'),
];

const browser = await chromium.launch({headless: true});
try {
  const context = await browser.newContext({serviceWorkers: 'block', viewport: {width: 320, height: 820}});
  const page = await context.newPage();
  const errors = [], unexpected = [];
  let reports = 0;
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.setFixedTime(now);
  await context.addInitScript(() => {
    indexedDB.open = () => { throw new Error('Storage is disabled in the synthetic preview'); };
  });
  // Every response is fulfilled inside Playwright. The market endpoint never receives a request.
  await context.route('**/*', async route => {
    const {origin: host, pathname} = new URL(route.request().url());
    if (host === origin) {
      if (pathname === '/') return route.fulfill({contentType: 'text/html', body: html});
      if (pathname === '/api/market') {
        reports++;
        return route.fulfill({json: {version: 1, rows}});
      }
      if (pathname === '/styles.css' || /^\/src\/(?:[\w-]+\/)*[\w.-]+\.(?:js|woff2)$/.test(pathname)) {
        return route.fulfill({path: fileURLToPath(new URL(pathname.slice(1), root))});
      }
    }
    unexpected.push(route.request().url());
    return route.abort();
  });
  await page.goto(origin);
  await page.evaluate(async ({source, sourceUrl}) => {
    const {indicators} = await import('/src/market-indicators.js');
    const {createMarketHeader} = await import('/src/market-header.js');
    const {blankModel, createProvider, createAccount, createPosition, totalEUR, valueEUR} = await import('/src/model.js');
    const {allocationBreakdown, renderAllocationDonut} = await import('/src/allocation-ui.js');

    const model = blankModel();
    model.providers.push(createProvider({id: 'test', name: 'Testdepot'}));
    model.accounts.push(createAccount({id: 'account', name: 'Testkonto', providerId: 'test'}, model));
    for (const [kind, quantity, price] of [['etf', 3, 25], ['crypto', 1, 25]]) {
      model.positions.push(createPosition({id: kind, name: kind, kind, quantity, price,
        providerId: 'test', accountId: 'account'}, model));
    }
    const types = {etf: 'ETF', crypto: 'Krypto'};
    const allocation = () => allocationBreakdown(model, valueEUR, types);
    const legend = document.querySelector('#allocationLegend');
    legend.innerHTML = renderAllocationDonut(allocation(), {
      money: value => value + ' €', esc: String, colors: {}, netTotal: totalEUR(model),
    }).legend;
    window.readCard30Portfolio = () => ({
      model: JSON.stringify(model), allocation: allocation(), total: totalEUR(model), legend: legend.innerHTML,
    });

    // Register only in this browser document, before invoking the existing renderer.
    indicators.push({id: 'cnnTest', primary: ['synthetic', 'cnn-fixture'], label: ['CNN', 'Test'], name: 'CNN Fear & Greed · Testvorschau',
      source, url: sourceUrl, description: 'Synthetischer Datensatz zum US-Aktienindex.', period: 'Skala 0–100', age: 7});
    createMarketHeader();
  }, {source, sourceUrl});

  const snapshot = () => page.evaluate(() => window.readCard30Portfolio());
  const baseline = await snapshot();
  assert.equal(baseline.total, 100);
  assert.deepEqual(baseline.allocation.slices.map(({value, percent}) => [value, percent]), [[75, 75], [25, 25]]);
  await page.getByRole('button', {name: 'Markt', exact: true}).press('Enter');
  const cnn = page.getByRole('button', {name: 'CNN Fear & Greed · Testvorschau · 0 · 03.12.2026 · Details'});
  const us = page.getByRole('button', {name: 'US-Aktienstimmung · Fear & Greed (FolioLab) · 66 · 04.12.2026 · Details'});
  const crypto = page.getByRole('button', {name: 'Krypto Fear & Greed · 31 · 05.12.2026 · Details'});
  await cnn.waitFor();
  assert.equal(reports, 1);
  assert.equal(await page.locator('#climateSentiment').textContent(), '48,5');

  const dialog = page.locator('#marketSheet');
  for (const [trigger, label, value, provider] of [
    [us, 'US-Aktienstimmung · Fear & Greed (FolioLab)', '66', 'S&P Dow Jones Indices · FRED SP500 ↗'],
    [crypto, 'Krypto Fear & Greed', '31', 'Alternative.me ↗'],
  ]) {
    await trigger.press('Enter');
    await page.getByRole('dialog', {name: label, exact: true}).waitFor();
    assert.equal(await dialog.locator('.market-detail-value').innerText(), value);
    assert.ok(await dialog.getByRole('link', {name: provider, exact: true}).isVisible());
    await page.keyboard.press('Escape');
    await dialog.waitFor({state: 'hidden'});
  }

  assert.ok(await crypto.evaluate(el => document.activeElement === el));
  await page.keyboard.press('Tab');
  assert.ok(await cnn.evaluate(el => document.activeElement === el));
  assert.equal(await cnn.locator('b').innerText(), '0');
  await page.keyboard.press('Enter');
  await page.getByRole('dialog', {name: 'CNN Fear & Greed · Testvorschau', exact: true}).waitFor();
  const attribution = dialog.getByRole('link', {name: source + ' ↗', exact: true});
  assert.equal(await attribution.getAttribute('href'), sourceUrl);
  for (const locator of [dialog, dialog.getByText('0', {exact: true}), dialog.getByText('Stand 03.12.2026', {exact: true}), attribution]) {
    const box = await locator.boundingBox();
    assert.ok(box && box.width > 0 && box.height > 0 && box.x >= 0 && box.x + box.width <= 320
      && box.y >= 0 && box.y + box.height <= 820, 'Visible within the mobile viewport');
  }
  await page.keyboard.press('Tab');
  assert.ok(await dialog.getByRole('button', {name: 'Schließen'}).evaluate(el => document.activeElement === el));
  await page.keyboard.press('Tab');
  assert.ok(await attribution.evaluate(el => document.activeElement === el));
  await page.keyboard.press('Escape');
  await dialog.waitFor({state: 'hidden'});
  assert.ok(await cnn.evaluate(el => document.activeElement === el));
  assert.deepEqual(await snapshot(), baseline);
  assert.deepEqual(await page.evaluate(() => indexedDB.databases()), []);
  assert.deepEqual(unexpected, []);
  assert.deepEqual(errors, []);
  console.log('Karte 30 · CNN-Synthesewert 0, Quellen und Stand, Tastatur bei 320 px, unverändertes Testportfolio: PASS');
} finally {
  await browser.close();
}
