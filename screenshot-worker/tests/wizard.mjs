// Optional. Run from the combined checkout with Playwright, jose and Miniflare installed:
// SETUP_BINARY=/usr/bin/chromium node --test screenshot-worker/tests/wizard.mjs
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { Miniflare } from 'miniflare';
import approval from '../platform/approval.js';
import release from '../../src/screenshot-preview/service.js';
import { cases, message, sandbox, url } from './support.mjs';

const { host, origin } = new URL(url);
// Chromium stays offline. Only this fixture supplies an exchange to the real chooser.
const service = `
import { createWebService } from '/offline/screenshot-web.js';
Object.defineProperty(navigator, 'onLine', { value: true });
export default createWebService(async request => {
  const { signal, headers, method, url } = request;
  const id = headers.get('x-foliolab-attempt');
  const abort = () => window.cancelMock(id);
  signal.addEventListener('abort', abort, { once: true });
  try {
    const reply = await window.pagesMock(url, method, Object.fromEntries(headers), await request.text());
    const response = new Response(new Uint8Array(reply.bytes), { status: reply.status, headers: reply.headers });
    Object.defineProperties(response, { url: { value: url }, type: { value: 'basic' } });
    if (signal.aborted) window.lateReply = response;
    return response;
  } finally {
    signal.removeEventListener('abort', abort);
  }
});`;

// The listener has a loopback Host. Construct a synthetic Pages context in workerd.
// The local control binding relays the browser abort without closing the reply channel.
const pages = `
  import { onRequest } from './platform/pages.js';
  export default { async fetch(input, env) {
    const { target, method, headers, body } = await input.json();
    const controller = new AbortController();
    env.STOP.fetch(input.url, { headers: { id: headers['x-foliolab-attempt'] } })
      .then(() => controller.abort());
    const request = new Request(target, { method, headers, body, signal: controller.signal });
    return onRequest({ request, env });
  } };`;

function platform(pins, active, outboundService, key) {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const pkg = root + 'screenshot-worker/';
  // Present the already installed ESM package to workerd without a bundler or module fallback.
  const dir = dirname(fileURLToPath(import.meta.resolve('jose')));
  const esm = (path, contents) => ({ type: 'ESModule', path, contents });
  const modules = [
    esm(pkg + 'offline/jose', "export * from '../../jose/index.js';"),
    ...readdirSync(dir, { recursive: true }).filter(n => n.endsWith('.js'))
      .map(n => esm(root + 'jose/' + n, readFileSync(join(dir, n), 'utf8'))),
    esm(root + 'src/strict-json.js'), ...readdirSync(pkg + 'src').map(n => esm(pkg + 'src/' + n)),
    ...['access.js', 'pages.js', 'web-entry.js'].map(n => esm(pkg + 'offline/' + n))
  ];
  const local = { modulesRoot: root, compatibilityDate: '2026-07-01',
    compatibilityFlags: ['nodejs_compat', 'enable_request_signal', 'enable_abortsignal_rpc'],
    outboundService: () => { throw new Error('Offline'); } };
  const platformDir = pkg + 'platform/';
  const sources = [esm(platformDir + 'config.js'),
    esm(platformDir + 'approval.js', 'export default ' + JSON.stringify(pins)), ...modules];
  const serviceBindings = {
    SCREENSHOT_WEB: { name: 'core', entrypoint: 'WebEntry' },
    STOP: async req => {
      await active.get(req.headers.get('id'))?.promise;
      return new Response(null);
    }
  };
  return new Miniflare({ cf: false, host: '127.0.0.1', port: 0, unsafeInspectDurableObjects: true, workers: [
    { ...local, name: 'pages', serviceBindings,
      modules: [esm(pkg + 'wizard.js', pages), esm(platformDir + 'pages.js'), ...sources] },
    { ...local, name: 'core', modules: [esm(platformDir + 'worker.js'), ...sources],
      bindings: { OPENAI_API_KEY: key }, outboundService,
      durableObjects: { SCREENSHOT_GATE: { className: 'Gate', useSQLite: true } } }
  ] });
}

test('dashboard → web chooser → synthetic Pages → workerd WebEntry and SQLite → confirmed draft', { timeout: 30000 }, async t => {
  assert.deepEqual([release, approval], [null, null]);
  const s = sandbox(t);
  const network = t.mock.method(globalThis, 'fetch', () => { throw Error('Offline'); });
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const kid = 'ephemeral', now = Math.floor(Date.now() / 1000);
  const config = { host, issuer: 'https://issuer.example.invalid', audience: 'wizard', owner: 'owner',
    jwks: { keys: [{ ...await exportJWK(publicKey), kid, alg: 'RS256' }] } };
  const signed = await new SignJWT({ type: 'app', sub: config.owner, iss: config.issuer,
    aud: [config.audience], iat: now, exp: now + 120 }).setProtectedHeader({ alg: 'RS256', kid }).sign(privateKey);
  const active = new Map(), key = randomUUID();
  const pins = { validUntil: Date.now() + 120_000, access: config, ceiling: await s.services.estimate() };
  const mf = platform(pins, active, async request => {
    assert.equal(request.url, 'https://api.openai.com/v1/responses');
    assert.equal(request.method, 'POST');
    assert.equal(request.headers.get('authorization'), 'Bearer ' + key);
    assert.ok(!request.headers.has('cookie') && !request.headers.has('cf-access-jwt-assertion'));
    assert.equal((await request.json()).store, false);
    return s.services.send(request);
  }, key);
  t.after(() => mf.dispose());
  await mf.ready;
  const db = await mf.unsafeGetDurableObjectStorage('core', 'Gate', { name: 'instance' });
  const rows = () => db.exec('SELECT attempt, cost, active FROM attempts ORDER BY attempt');

  const browser = await chromium.launch({ executablePath: process.env.SETUP_BINARY, args: ['--disable-background-networking'] });
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true, serviceWorkers: 'block' });
  page.setDefaultTimeout(7500);
  const errors = [], statuses = [], attempts = new Set();
  let assertion;
  page.on('pageerror', e => errors.push(e.message));
  await page.exposeFunction('cancelMock', id => active.get(id)?.resolve());
  await page.exposeBinding('pagesMock', async ({ frame }, target, method, headers, body) => {
    assert.equal(frame, page.mainFrame());
    assert.equal(frame.url(), origin + '/');
    assert.equal(target, url);
    assert.equal(method, 'POST');
    assert.deepEqual(Object.keys(headers).sort(), ['content-type', 'x-foliolab-attempt', 'x-foliolab-csrf']);
    const id = headers['x-foliolab-attempt'];
    assert.ok(!attempts.has(id));
    attempts.add(id);
    active.set(id, Promise.withResolvers());
    try {
      // Only the simulated edge adds the assertion. Neither key nor assertion enters the page.
      if (assertion) headers['cf-access-jwt-assertion'] = assertion;
      const response = await mf.dispatchFetch('https://harness.invalid/', {
        method: 'POST', redirect: 'manual', body: JSON.stringify({ target, method, headers: { ...headers, host, origin }, body })
      });
      assert.ok(!response.redirected && !response.headers.has('location'));
      statuses.push(response.status);
      return { status: response.status, headers: [...response.headers], bytes: [...await response.bytes()] };
    } finally { active.get(id).resolve(); active.delete(id); }
  });
  await page.route('**/*', route => {
    const req = route.request(), u = new URL(req.url()), path = u.pathname.slice(1) || 'index.html';
    if (u.origin === origin && req.method() === 'GET' && !u.search) {
      if (path === 'src/screenshot-preview/service.js') return route.fulfill({ contentType: 'text/javascript', body: service });
      if (/^(offline\/screenshot-web\.js|index\.html|styles\.css|manifest\.webmanifest|src\/(?:screenshot-preview\/)?[\w-]+\.js|src\/fonts\/[\w-]+\.woff2|icons\/[\w.-]+)$/.test(path))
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
    assert.match(await panel.locator('#notice').innerText(), /^Du sendest 1 Bild.*OpenAI.*0,05/);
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
  assert.deepEqual(await rows(), []);
  assertion = signed;
  await retry.check();
  await send.evaluate(button => button.click());
  assert.equal(attempts.size, 1);
  assert.equal(s.calls, 0);
  answer('priceOnly');
  await send.click();
  await page.locator('#setupComparison input:checked').waitFor();
  assert.deepEqual(statuses, [401, 200]);
  assert.equal((await rows()).length, 1);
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
  const started = Promise.withResolvers(), late = Promise.withResolvers();
  const delayed = late.promise.then(s.respond);
  s.respond = () => { started.resolve(); return delayed; };
  try {
    await send.click();
    await started.promise;
    assert.equal((await rows()).filter(r => r.active).length, 1);
    await button('Abbrechen').click();
    await page.waitForFunction(() => window.lateReply?.bodyUsed);
    // The real RPC must release its reservation while the provider is still stalled.
    for (let i = 0; i < 100 && (await rows()).some(r => r.active); i++) await delay(20);
    assert.deepEqual(await rows(), [...attempts].slice(1).sort().map(attempt => ({ attempt, cost: 50000, active: 0 })));
  } finally { late.resolve(); }
  assert.equal((await delayed).status, 200);
  assert.equal(s.calls, 3);
  assert.deepEqual(await read(), saved);
  assert.deepEqual(statuses, [401, 200, 200, 504]);
  assert.equal(attempts.size, 4);
  assert.equal(await page.locator('#setupComparison').innerText(), '');
  assert.equal(network.mock.callCount(), 0);
  assert.deepEqual(errors, []);
});
