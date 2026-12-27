// Optional. Run from the Web checkout (SW663) with Playwright and jose as in access.mjs:
// SETUP_BINARY=/usr/bin/chromium node --test <worker-checkout>/screenshot-worker/tests/wizard.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { forwardWeb } from '../offline/pages.js';
import { analyzeWeb } from '../offline/web-entry.js';
import { cases, message, sandbox, url } from './support.mjs';

const { host, origin } = new URL(url);
// Only the offline test origin substitutes service.js. Preserve the wizard's
// credential-free mock and transmit raw bytes to its existing response reader.
const service = `
export default async function fetchMock(path, { method, headers, body, signal, ...options }) {
  if (location.origin !== '${origin}' || path !== '/api/v1/screenshots' || method !== 'POST' ||
      options.mode !== 'same-origin' || options.credentials !== 'omit' || options.cache !== 'no-store' ||
      options.redirect !== 'error' || options.referrerPolicy !== 'no-referrer') throw Error('Offline only');
  signal.throwIfAborted();
  const id = headers['X-FolioLab-Attempt'];
  const abort = () => window.cancelMock(id);
  signal.addEventListener('abort', abort, { once: true });
  try {
    const reply = await window.pagesMock(path, method, { ...headers, 'X-FolioLab-CSRF': '1' }, body);
    signal.throwIfAborted();
    return new Response(new Uint8Array(reply.bytes), { status: reply.status, headers: reply.headers });
  } finally {
    signal.removeEventListener('abort', abort);
  }
}`;

test('dashboard → selected image → offline Pages and shared analysis → confirmed draft', { timeout: 30000 }, async t => {
  const s = sandbox(t);
  t.mock.timers.enable({ apis: ['Date'], now: s.time });
  const network = t.mock.method(globalThis, 'fetch', () => { throw Error('Offline'); });
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const kid = 'ephemeral', now = s.time / 1000;
  const config = { host, issuer: 'https://issuer.example.invalid', audience: 'wizard', owner: 'owner',
    jwks: { keys: [{ ...await exportJWK(publicKey), kid, alg: 'RS256' }] } };
  const signed = await new SignJWT({ type: 'app', sub: config.owner, iss: config.issuer,
    aud: [config.audience], iat: now, exp: now + 120 }).setProtectedHeader({ alg: 'RS256', kid }).sign(privateKey);
  const services = { apiKey: 'synthetic', gate: { getByName: name => name === 'instance' && s.services.ledger },
    upperBound: s.services.estimate, transport: s.services.send };
  const binding = { analyze: (req, stop) => analyzeWeb(req, structuredClone(config), services, stop) };

  const browser = await chromium.launch({ executablePath: process.env.SETUP_BINARY, args: ['--disable-background-networking'] });
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true, serviceWorkers: 'block' });
  page.setDefaultTimeout(7500);
  const errors = [], statuses = [], active = new Map(), attempts = new Set();
  let assertion;
  page.on('pageerror', e => errors.push(e.message));
  await page.exposeFunction('cancelMock', id => active.get(id)?.abort());
  await page.exposeBinding('pagesMock', async ({ frame }, path, method, headers, body) => {
    assert.equal(frame, page.mainFrame());
    assert.equal(frame.url(), origin + '/');
    assert.equal(origin + path, url);
    assert.deepEqual(Object.keys(headers).sort(), ['Content-Type', 'X-FolioLab-Attempt', 'X-FolioLab-CSRF']);
    const id = headers['X-FolioLab-Attempt'], controller = new AbortController();
    assert.ok(!attempts.has(id));
    attempts.add(id);
    active.set(id, controller);
    try {
      // Only the simulated edge adds the assertion. Neither key nor assertion enters the page.
      if (assertion) headers['cf-access-jwt-assertion'] = assertion;
      const request = new Request(url, { method, headers: { ...headers, host, origin }, body, signal: controller.signal });
      const response = await forwardWeb(request, config, binding);
      assert.ok(!response.url && !response.redirected);
      statuses.push(response.status);
      return { status: response.status, headers: [...response.headers], bytes: [...await response.bytes()] };
    } finally { active.delete(id); }
  });
  await page.route('**/*', route => {
    const req = route.request(), u = new URL(req.url()), path = u.pathname.slice(1) || 'index.html';
    if (u.origin === origin && req.method() === 'GET' && !u.search) {
      if (path === 'src/screenshot-preview/service.js') return route.fulfill({ contentType: 'text/javascript', body: service });
      if (/^(index\.html|styles\.css|manifest\.webmanifest|src\/(?:screenshot-preview\/)?[\w-]+\.js|src\/fonts\/[\w-]+\.woff2|icons\/[\w.-]+)$/.test(path))
        return route.fulfill({ path });
    }
    errors.push(req.method());
    return route.abort();
  });
  await page.goto(origin);
  await page.waitForFunction(() => performance.getEntriesByName('foliolab-interactive').length);
  const panel = page.locator('[data-screenshot-selection]');
  const button = name => panel.getByRole('button', { name, exact: true });
  const send = button('Mit OpenAI auslesen');
  const read = () => page.evaluate(async () => {
    const { openPortfolioDB, readPortfolioRecord } = await import('/src/atomic-storage.js');
    const db = await openPortfolioDB();
    try {
      const record = await readPortfolioRecord(db);
      return record ? JSON.parse(record.raw) : null;
    } finally { db.close(); }
  });
  const file = { name: 'synthetic.png', mimeType: 'image/png', buffer: Buffer.from(cases[0].request.png, 'base64') };
  async function selectImage() {
    const before = attempts.size;
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button('Bilder auswählen').click()]);
    await chooser.setFiles(file);
    await send.waitFor();
    assert.match(await panel.locator('#notice').innerText(), /1 Bild.*OpenAI.*0,05/);
    assert.equal(attempts.size, before);
  }
  function answer(id) {
    const { response } = cases.find(c => c.id === id);
    s.respond = () => Response.json(message(JSON.stringify(response)));
  }
  await page.locator('#dashboardAddAsset').click();
  await selectImage();
  assert.deepEqual(statuses, []);
  await send.click();
  const retry = panel.getByRole('checkbox', { name: /Bild 1 erneut/ });
  await retry.waitFor();
  assert.deepEqual(statuses, [401]);
  assert.deepEqual(s.rows(), []);
  assertion = signed;
  await retry.check();
  assert.equal(s.calls, 0);
  answer('priceOnly');
  await send.click();
  await page.locator('#setupComparison input:checked').waitFor();
  assert.deepEqual(statuses, [401, 200]);
  assert.equal(s.rows().length, 1);
  await page.locator('#setupDialog [data-setup=review]').click();
  const save = page.locator('#setupDialog [data-setup=depot]');
  await save.click();
  await page.getByRole('alert').filter({ hasText: /ausdrücklich/ }).waitFor();
  await page.locator('#setupDialog [name=approved]').check();
  assert.equal(await read(), null);
  await save.click();
  await page.locator('#editDialog').waitFor({ state: 'hidden' });
  const saved = await read();
  assert.deepEqual(saved.positions.map(p => p.quantityExact), ['10']);
  assert.deepEqual(saved.bookings, []);
  assert.doesNotMatch(JSON.stringify(saved), /iVBOR|synthetic\.png|attempt/);

  await page.locator('#dashboardAddAsset').click();
  await selectImage();
  answer('newBalance');
  await send.click();
  await page.locator('#setupComparison').filter({ hasText: /10 → 12/ }).waitFor();
  assert.deepEqual(await read(), saved);
  await button('Abbrechen').click();
  await selectImage();
  const started = Promise.withResolvers(), stopped = Promise.withResolvers();
  s.respond = (_, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => { stopped.resolve(); reject(Error('cancelled')); }, { once: true });
    started.resolve();
  });
  await send.click();
  await started.promise;
  await button('Abbrechen').click();
  await stopped.promise;
  assert.equal(s.calls, 3);
  assert.deepEqual(await read(), saved);
  assert.deepEqual(statuses, [401, 200, 200, 504]);
  assert.equal(attempts.size, 4);
  assert.deepEqual(s.rows().map(r => [r.cost, r.active]), [[50000, 0], [50000, 0], [50000, 0]]);
  assert.equal(await page.locator('#setupComparison').innerText(), '');
  assert.equal(network.mock.callCount(), 0);
  assert.deepEqual(errors, []);
});
