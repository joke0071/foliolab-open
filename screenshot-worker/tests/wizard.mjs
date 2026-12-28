// Optional. Run from the combined checkout with Playwright, jose and Miniflare installed:
// SETUP_BINARY=/usr/bin/chromium node --test screenshot-worker/tests/wizard.mjs
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { prepare } from '../platform/build.mjs';
import { launchScreenshotBrowser, navigateOffline } from '../../tests/screenshot-browser.mjs';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { Miniflare } from 'miniflare';
import approval from '../platform/approval.js';
import release from '../../src/screenshot-preview/service.js';
import { cases, message, sandbox, url } from './support.mjs';

const { host, origin } = new URL(url);
// Only replace the network boundary. Load the actual built service from _site.
function intercept() {
  Object.defineProperty(navigator, 'onLine', { value: true });
  window.fetch = async request => {
    const { signal, headers, method, url } = request;
    if (request.mode !== 'same-origin' || request.credentials !== 'same-origin' ||
        request.redirect !== 'error' || request.cache !== 'no-store' || request.referrerPolicy !== 'no-referrer') throw Error();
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
  };
}

// The listener has a loopback Host. Construct a synthetic Pages context in workerd.
// The local control binding relays the browser abort without closing the reply channel.
const pages = `
  import { onRequest } from '../functions/api/v1/screenshots.js';
  export default { async fetch(input, env) {
    const { target, method, headers, body } = await input.json();
    const controller = new AbortController();
    env.STOP.fetch(input.url, { headers: { id: headers['x-foliolab-attempt'] } })
      .then(() => controller.abort());
    const request = new Request(target, { method, headers, body, signal: controller.signal });
    return onRequest({ request, env });
  } };`;

function platform(out, active, outboundService, key) {
  const root = out + sep;
  const worker = JSON.parse(readFileSync(join(out, 'screenshot-worker/wrangler.jsonc')));
  const { production } = JSON.parse(readFileSync(join(out, 'pages-settings.json'))).deployment_configs;
  const rpc = production.services.SCREENSHOT_WEB;
  const [gate] = worker.durable_objects.bindings;
  assert.equal(production.fail_open, false);
  assert.deepEqual([worker.workers_dev, worker.preview_urls], [false, false]);
  assert.deepEqual(worker.migrations[0].new_sqlite_classes, [gate.class_name]);
  const pkg = root + 'screenshot-worker/';
  // Present the already installed ESM package to workerd without a bundler or module fallback.
  const dir = root + 'node_modules/jose/dist/webapi';
  const esm = (path, contents) => ({ type: 'ESModule', path, contents });
  const modules = [
    esm(pkg + 'offline/jose', "export * from '../../jose/index.js';"),
    ...readdirSync(dir, { recursive: true }).filter(n => n.endsWith('.js'))
      .map(n => esm(root + 'jose/' + n, readFileSync(join(dir, n), 'utf8'))),
    esm(root + 'src/strict-json.js'), ...readdirSync(pkg + 'src').map(n => esm(pkg + 'src/' + n)),
    ...['access.js', 'pages.js', 'web-entry.js'].map(n => esm(pkg + 'offline/' + n))
  ];
  const local = cfg => ({ modulesRoot: root, compatibilityDate: cfg.compatibility_date,
    compatibilityFlags: cfg.compatibility_flags, outboundService: () => { throw new Error('Offline'); } });
  const platformDir = pkg + 'platform/';
  const sources = [esm(platformDir + 'config.js'), esm(platformDir + 'approval.js'), ...modules];
  const serviceBindings = {
    SCREENSHOT_WEB: { name: rpc.service, entrypoint: rpc.entrypoint },
    STOP: async req => {
      await active.get(req.headers.get('id'))?.promise;
      return new Response(null);
    }
  };
  return new Miniflare({ cf: false, host: '127.0.0.1', port: 0, unsafeInspectDurableObjects: true, workers: [
    { ...local(production), name: 'pages', serviceBindings,
      modules: [esm(pkg + 'wizard.js', pages), esm(root + 'functions/api/v1/screenshots.js'),
        esm(platformDir + 'pages.js'), ...sources] },
    { ...local(worker), name: worker.name, modules: [esm(pkg + worker.main), ...sources],
      bindings: { OPENAI_API_KEY: key }, outboundService,
      durableObjects: { [gate.name]: { className: gate.class_name, useSQLite: true } } }
  ] });
}

test('private staging matches the static release inventory and excludes server pins', async t => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const temp = mkdtempSync(join(tmpdir(), 'staging-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const file = join(temp, 'pins.json');
  const { publicKey } = await generateKeyPair('RS256');
  const jwk = { ...await exportJWK(publicKey), kid: randomUUID() };
  const worker = randomUUID();
  const access = { host, issuer: 'https://issuer.example.invalid', audience: randomUUID(), owner: randomUUID(),
    jwks: { keys: [jwk] } };
  const approval = { access, validUntil: Date.now() + 120_000, ceiling: await sandbox(t).services.estimate() };
  writeFileSync(file, JSON.stringify({ worker, approval }));
  const site = join(await prepare(file), '_site');
  function files(dir) {
    return readdirSync(dir, { recursive: true, withFileTypes: true }).filter(f => !f.isDirectory()).map(f => {
      assert.ok(f.isFile());
      return relative(dir, join(f.parentPath, f.name));
    });
  }
  // Independent of the precache list. Mirror the existing release copy in import.yml.
  const expected = new Map(files(join(root, '_site')).map(name => [name, join(root, '_site', name)]));
  for (const name of ['index.html', 'styles.css', 'manifest.webmanifest', 'sw.js', 'LICENSE',
    ...['src', 'icons'].flatMap(dir => files(join(root, dir)).map(name => join(dir, name)))]) {
    expected.set(name, join(root, name));
  }
  assert.deepEqual(files(site).sort(), [...expected.keys()].sort());
  const service = join('src', 'screenshot-preview', 'service.js');
  for (const [name, source] of expected) {
    const data = readFileSync(join(site, name));
    if (![service, 'sw.js', '_routes.json'].includes(name)) assert.ok(data.equals(readFileSync(source)), name);
    for (const marker of [worker, access.issuer, access.owner, access.audience, jwk.kid, jwk.n, 'inputNanoUSD', 'OPENAI_API_KEY']) {
      assert.ok(!data.includes(marker), name);
    }
  }
  await t.test('only the service-derived suffix changes the private cache name', () => {
    const sw = readFileSync(join(root, 'sw.js'), 'utf8');
    const [prefix] = sw.match(/^const CACHE='foliolab-open-v\d+/);
    const hash = createHash('sha256').update(readFileSync(join(site, service))).digest('hex').slice(0, 16);
    assert.equal(readFileSync(join(site, 'sw.js'), 'utf8'), sw.replace(prefix, prefix + '-web-' + hash));
  });
});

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
  const temp = mkdtempSync(join(tmpdir(), 'wizard-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const pinsFile = join(temp, 'pins.json');
  const build = approval => {
    writeFileSync(pinsFile, JSON.stringify({ worker: 'core', approval }));
    return prepare(pinsFile);
  };
  await assert.rejects(build(null));
  await assert.rejects(build({ ...pins, OPENAI_API_KEY: 'forbidden' }));
  await assert.rejects(build({ ...pins, access: { ...config, jwks: { keys: [] } } }));
  await assert.rejects(build({ ...pins, validUntil: Date.now() }));
  await assert.rejects(build({ ...pins, ceiling: { ...pins.ceiling, inputNanoUSD: 100_000 } }));
  await assert.rejects(build({ ...pins, access: { ...config, owner: '' } }));
  const out = await build(pins);
  const site = join(out, '_site');
  assert.deepEqual(JSON.parse(readFileSync(join(site, '_routes.json'))),
    { version: 1, include: ['/api/market', new URL(url).pathname], exclude: [] });
  const service = readFileSync(join(site, 'src/screenshot-preview/service.js'), 'utf8');
  assert.ok(!service.includes(config.issuer) && !service.includes(config.jwks.keys[0].n));
  let browserPng, providerPng;
  const mf = platform(out, active, async request => {
    assert.equal(request.url, 'https://api.openai.com/v1/responses');
    assert.equal(request.method, 'POST');
    assert.equal(request.headers.get('authorization'), 'Bearer ' + key);
    assert.ok(!request.headers.has('cookie') && !request.headers.has('cf-access-jwt-assertion'));
    const payload = await request.json();
    assert.equal(payload.store, false);
    providerPng = payload.input[0].content[0].image_url;
    return s.services.send(request);
  }, key);
  t.after(() => mf.dispose());
  await mf.ready;
  const db = await mf.unsafeGetDurableObjectStorage('core', 'Gate', { name: 'instance' });
  const rows = () => db.exec('SELECT attempt, cost, active FROM attempts ORDER BY attempt');

  const browser = await launchScreenshotBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({ serviceWorkers: 'block' });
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
    browserPng = JSON.parse(body).png;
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
      if (/^(index\.html|styles\.css|manifest\.webmanifest|src\/(?:screenshot-preview\/)?[\w-]+\.js|src\/fonts\/[\w-]+\.woff2|icons\/[\w.-]+)$/.test(path))
        return route.fulfill({ path: join(site, path) });
    }
    errors.push(req.method());
    return route.abort();
  });
  await navigateOffline(page, origin);
  await page.evaluate(intercept);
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
  // Compare decoded pixels even when the Worker chooses a different zlib encoding.
  async function pixelHash({ canvas, png }) {
    if (png) {
      const bytes = Uint8Array.from(atob(png), c => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      canvas.getContext('2d').drawImage(bitmap, 0, 0);
      bitmap.close();
    }
    const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
    return String(new Uint8Array(await crypto.subtle.digest('SHA-256', pixels.data)));
  }
  const file = { name: 'synthetic.png', mimeType: 'image/png', buffer: Buffer.from(cases[0].request.png, 'base64') };
  async function selectImage(crop) {
    const before = attempts.size;
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button('Bilder auswählen').click()]);
    await chooser.setFiles(crop ? { ...file, buffer: Buffer.from(crop.png, 'base64') } : file);
    await button('Bereich übernehmen').waitFor();
    assert.equal(await send.count(), 0);
    assert.equal(attempts.size, before);
    if (crop) {
      await panel.locator('.crop summary').click();
      await panel.getByLabel('Links', { exact: true }).fill('2');
      await panel.getByText(/Vorschau 1:1 · 960 × 375 px/).waitFor();
      const canvas = await panel.locator('.zoom canvas').elementHandle();
      assert.equal(await page.evaluate(pixelHash, { canvas }), crop.hash);
      assert.equal(attempts.size, before);
    }
    await button('Bereich übernehmen').click();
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
  // Both geometry limits exactly. Exclude the red strip and keep fine signs at both edges.
  const crop = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 962; canvas.height = 375;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'white'; ctx.fillRect(0, 0, 962, 375);
    ctx.fillStyle = 'red'; ctx.fillRect(0, 0, 2, 375);
    ctx.fillStyle = 'black'; ctx.font = '10px monospace';
    ctx.fillText('−0,00001083  +12.345,67', 2, 10);
    ctx.textAlign = 'right'; ctx.fillText('-1,09 %  +0,01', 962, 372);
    const pixels = ctx.getImageData(2, 0, 960, 375);
    const hash = String(new Uint8Array(await crypto.subtle.digest('SHA-256', pixels.data)));
    return { png: canvas.toDataURL().split(',')[1], hash };
  });
  await selectImage(crop);
  const update = cases.find(c => c.id === 'newBalance').response;
  s.respond = () => Response.json(message(JSON.stringify({ ...update, coverage: 'complete' })));
  await send.click();
  const comparison = page.locator('#setupComparison').filter({ hasText: /10 → 12/ });
  await comparison.waitFor();
  assert.match(await comparison.innerText(), /Teilbild · Nur sichtbare Positionen/);
  const input = Buffer.from(browserPng, 'base64');
  assert.ok(input.length <= 96 * 1024);
  assert.deepEqual([input.readUInt32BE(16), input.readUInt32BE(20)], [960, 375]);
  assert.match(providerPng, /^data:image\/png;base64,/);
  const png = providerPng.split(',')[1];
  assert.equal(await page.evaluate(pixelHash, { png }), crop.hash);
  const output = Buffer.from(png, 'base64');
  assert.ok(output.subarray(0, 33).equals(input.subarray(0, 33)));
  assert.ok(inflateSync(output.subarray(41, -16)).equals(inflateSync(input.subarray(41, -16))));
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
