import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { chromium, firefox, webkit } from 'playwright';
import { CMC_URL } from './fixtures/card29-cmc-private/private-sentiment.mjs';

const fixture = new URL('./fixtures/card29-cmc-private/', import.meta.url);
const assets = new Map(await Promise.all([
  ['/', 'index.html', 'text/html'],
  ['/private-sentiment.css', 'private-sentiment.css', 'text/css'],
  ['/private-sentiment.mjs', 'private-sentiment.mjs', 'text/javascript']
].map(async ([route, name, type]) => [route, {type, body: await readFile(new URL(name, fixture), 'utf8')}])));

const indexTime = '2040-01-02T00:00:00.000Z';
const apiTime = '2040-01-02T01:00:00.000Z';
const receivedAt = '2040-01-02T01:01:00.000Z';
const driver = `
import { mountPrivateSentiment } from './private-sentiment.mjs';
let next = 0;
let offline = false;
let aborted = false;
let finish;
const calls = [];
window.cmcTest = {
  set(value) { next = value; }, offline(value) { offline = value; },
  calls, aborted: () => aborted, finish: () => finish()
};
function data(value) {
  return Response.json({
    data: {value, update_time: '${indexTime}'},
    status: {error_code: '0', timestamp: '${apiTime}'}
  });
}
mountPrivateSentiment(document.querySelector('main'), {
  clock: () => Date.parse('${receivedAt}'),
  online: () => navigator.onLine && !offline,
  request(url, options) {
    const {signal, ...requestOptions} = options;
    calls.push({url, ...requestOptions});
    if (next === 'slow') {
      signal.addEventListener('abort', () => { aborted = true; }, {once: true});
      return new Promise(resolve => { finish = () => resolve(data(100)); });
    }
    if (next === 'disconnect') {
      offline = true;
      throw new TypeError('Synthetic disconnect');
    }
    if (next === 429 || next === 503) return new Response(null, {status: next});
    return data(next);
  }
});
`;

const document = assets.get('/');
document.body = document.body.replace('</head>', '<script type="module" src="/test-driver.mjs"></script></head>');
assets.set('/test-driver.mjs', {type: 'text/javascript', body: driver});
const server = createServer((request, response) => {
  const asset = assets.get(request.url);
  if (!asset) return response.writeHead(404).end();
  response.writeHead(200, {'Content-Type': asset.type, 'Cache-Control': 'no-store'}).end(asset.body);
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;

async function verify(engineName, engine) {
  const browser = await engine.launch();
  try {
    const context = await browser.newContext({viewport: {width: 320, height: 720}});
    const page = await context.newPage();
    const outbound = [];
    const errors = [];
    await context.route('**/*', route => {
      const url = route.request().url();
      if (new URL(url).origin === origin) return route.continue();
      outbound.push(url);
      return route.abort();
    });
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin);
    await page.waitForFunction(() => window.cmcTest);
    const consent = page.getByRole('checkbox', {name: 'Private Anzeige für diese Sitzung aktivieren'});
    const button = page.getByRole('button', {name: 'CoinMarketCap-Index abrufen'});
    const status = page.getByRole('status');
    const result = page.locator('#cmc-result');
    const count = () => page.evaluate(() => window.cmcTest.calls.length);
    const set = value => page.evaluate(next => window.cmcTest.set(next), value);
    const expectStatus = text => status.getByText(text, {exact: true}).waitFor();
    assert.equal(await consent.isChecked(), false);
    assert.equal(await button.isEnabled(), false);
    assert.equal(await count(), 0);

    await consent.focus();
    await consent.press('Space');
    assert.equal(await consent.isChecked(), true);
    assert.equal(await count(), 0);
    for (const value of [0, 100]) {
      await set(value);
      await button.press('Enter');
      await expectStatus('CoinMarketCap-Index geladen.');
      assert.equal(await page.locator('#cmc-value').textContent(), String(value));
      const times = await result.locator('time').evaluateAll(nodes => nodes.map(node => node.dateTime));
      assert.deepEqual(times, [indexTime, apiTime, receivedAt]);
    }
    assert.equal(await page.getByText('Quelle: CoinMarketCap', {exact: true}).isVisible(), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
    assert.equal(CMC_URL, 'https://pro-api.coinmarketcap.com/public-api/v3/fear-and-greed/latest');
    const [request] = await page.evaluate(() => window.cmcTest.calls);
    assert.deepEqual(request, {
      url: CMC_URL, method: 'GET', headers: {Accept: 'application/json'}, mode: 'cors',
      credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer'
    });

    const expectCleared = async () => {
      assert.equal(await result.isVisible(), false);
      assert.equal(await page.locator('#cmc-value').textContent(), '');
      assert.equal(await result.locator('time[datetime]').count(), 0);
      assert.deepEqual(await result.locator('time').allTextContents(), ['', '', '']);
    };
    await set(429);
    await button.click();
    await expectStatus('CoinMarketCap begrenzt die Abrufe (HTTP 429).');
    await expectCleared();
    assert.equal(await count(), 3);

    await page.evaluate(() => window.cmcTest.offline(true));
    await button.click();
    await expectStatus('Offline. CoinMarketCap ist nicht erreichbar.');
    assert.equal(await count(), 3);
    await page.evaluate(() => window.cmcTest.offline(false));
    await set('disconnect');
    await button.click();
    await expectStatus('Offline. CoinMarketCap ist nicht erreichbar.');
    assert.equal(await count(), 4);
    assert.equal(await result.isVisible(), false);
    await page.evaluate(() => window.cmcTest.offline(false));

    await set('slow');
    await button.click();
    await expectStatus('CoinMarketCap wird abgerufen.');
    await consent.uncheck();
    await expectStatus('Private Anzeige ausgeschaltet.');
    assert.equal(await page.evaluate(() => window.cmcTest.aborted()), true);
    await page.evaluate(() => window.cmcTest.finish());
    await expectCleared();
    assert.deepEqual(await page.evaluate(() => window.cmcTest.calls.map(call => call.url)), Array(5).fill(CMC_URL));

    await consent.check();
    for (const [response, message] of [
      [503, 'CoinMarketCap-Index nicht verfügbar.'],
      [101, 'CoinMarketCap meldet ungültige oder veraltete Daten.']
    ]) {
      await set(0);
      await button.click();
      await expectStatus('CoinMarketCap-Index geladen.');
      await set(response);
      await button.click();
      await expectStatus(message);
      await expectCleared();
    }
    await set(100);
    await button.click();
    await expectStatus('CoinMarketCap-Index geladen.');
    const storage = await page.evaluate(async () => ({
      local: localStorage.length, session: sessionStorage.length, cookies: document.cookie,
      caches: await caches.keys(), databases: await indexedDB.databases()
    }));
    assert.deepEqual(storage, {local: 0, session: 0, cookies: '', caches: [], databases: []});
    await page.reload();
    await page.waitForFunction(() => window.cmcTest);
    assert.equal(await consent.isChecked(), false);
    assert.equal(await button.isEnabled(), false);
    assert.equal(await result.isVisible(), false);
    assert.equal(await count(), 0);
    assert.deepEqual(outbound, []);
    assert.deepEqual(errors, []);
    console.log(`${engineName} ${browser.version()}: synthetische Privatansicht bei 320 px bestanden`);
  } finally {
    await browser.close();
  }
}

try {
  const engines = {chromium, firefox, webkit};
  const selected = (process.env.UI_QUALITY_ENGINES || 'chromium').split(',');
  for (const name of (process.argv.length > 2 ? process.argv.slice(2) : selected)) {
    await verify(name, engines[name]);
  }
} finally {
  server.close();
}
