// Optional offline probe only. No deployment entrypoints or network fallback.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { Miniflare } from 'miniflare';
import { forwardWeb } from '../offline/pages.js';
import { analyzeWeb } from '../offline/web-entry.js';
import worker from '../src/index.js';
import { cases, message, post, sandbox, url, web } from './support.mjs';

const assertion = 'cf-access-jwt-assertion';
const host = new URL(url).host;
async function fixture() {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const kid = 'ephemeral';
  const config = { host, issuer: 'https://issuer.example.invalid', audience: 'pages-test',
    owner: 'synthetic-owner', jwks: { keys: [{ ...await exportJWK(publicKey), kid, alg: 'RS256' }] } };
  const now = Math.floor(Date.now() / 1000);
  const sign = (changes = {}, key = privateKey) => new SignJWT({
    iss: config.issuer, aud: [config.audience], type: 'app', sub: config.owner,
    iat: now, nbf: now, exp: now + 120, ...changes
  }).setProtectedHeader({ alg: 'RS256', typ: 'JWT', kid }).sign(key);
  const auth = { host, origin: web.origin, 'x-foliolab-csrf': '1', [assertion]: await sign() };
  return { config, sign, auth, now };
}

async function setup(t) {
  const s = sandbox(t);
  t.mock.timers.enable({ apis: ['Date'], now: s.time });
  const network = t.mock.method(globalThis, 'fetch', () => { throw new Error('Offline'); });
  t.after(() => assert.equal(network.mock.callCount(), 0));
  const reserve = t.mock.method(s.services.ledger, 'reserve');
  const services = {
    apiKey: randomUUID(), gate: { getByName: name => name === 'instance' && s.services.ledger },
    upperBound: t.mock.fn(s.services.estimate), transport: t.mock.fn(s.services.send)
  };
  return { ...await fixture(), s, services, reserve };
}

test('Pages and internal entry independently reject invalid inputs before reading or charging', async t => {
  const { config, sign, auth, now, s, services, reserve } = await setup(t);
  const binding = { analyze: t.mock.fn() };
  const wrong = token => ({ headers: { [assertion]: token } });
  const checks = [
    [401, wrong(await sign({ aud: ['other'] }))],
    [401, wrong(await sign({ aud: [config.audience, 'other'] }))],
    [401, wrong(await sign({ iss: 'https://other.invalid' }))],
    [401, wrong(await sign({ type: 'other' }))],
    [403, wrong(await sign({ sub: 'other' }))],
    [401, wrong(await sign({}, (await generateKeyPair('RS256')).privateKey))],
    [401, wrong(await sign({ exp: now }))], [401, wrong(await sign({ nbf: now + 1 }))],
    [401, wrong(await sign({ iat: now + 1 }))], [401, { omit: assertion }],
    [401, wrong(auth[assertion] + ',' + auth[assertion])],
    [403, { omit: 'host' }], [403, { headers: { host: 'alias.invalid' } }],
    [403, { target: url.replace(host, 'alias.invalid') }], [403, { target: url + '/' }],
    [403, { target: url + '?' }], [400, { method: 'PUT' }],
    [403, { omit: 'origin' }], [403, { headers: { origin: 'https://alias.invalid' } }],
    [403, { omit: 'x-foliolab-csrf' }], [403, { headers: { 'x-foliolab-csrf': '0' } }],
    [403, { headers: { 'X-FolioLab-Internal': 'verified' } }],
    [403, { omit: assertion, headers: { 'X-Internal': '1', cookie: web.cookie } }],
    [403, { headers: { authorization: 'Bearer fake' } }],
    [403, { headers: { 'cf-access-client-id': 'fake' } }],
    ...Object.keys(config).map(key => [key === 'jwks' ? 401 : 503, {}, { ...config, [key]: undefined }])
  ];
  for (const run of [(req, cfg) => forwardWeb(req, cfg, binding),
    (req, cfg) => analyzeWeb(req, cfg, services)]) {
    for (const [status, { omit, ...options }, cfg = config] of checks) {
      const req = post({ auth, ...options });
      if (omit) req.headers.delete(omit);
      const res = await run(req, cfg);
      assert.equal(res.status, status);
      assert.equal(res.headers.get('cache-control'), 'no-store');
      assert.equal(req.bodyUsed, false);
      assert.deepEqual(await res.json(), { version: 1,
        error: ({ 400: 'invalid', 401: 'unauthorized', 403: 'forbidden', 503: 'unavailable' })[status] });
    }
  }
  assert.equal(binding.analyze.mock.callCount(), 0);
  const request = () => post({ auth: { ...auth, cookie: web.cookie } });
  assert.equal((await analyzeWeb(request(), config, services)).status, 403);
  assert.equal((await forwardWeb(request(), config, undefined)).status, 503);
  assert.equal((await forwardWeb(request(), config, {
    analyze: req => analyzeWeb(req, { ...config, owner: 'other' }, services)
  })).status, 403);
  for (const headers of [{}, { 'x-foliolab-internal': 'verified' }]) {
    assert.equal((await worker.fetch(post({ auth, headers }), { ...services, ...config })).status, 503);
  }
  assert.deepEqual([services.upperBound.mock.callCount(), reserve.mock.callCount(), s.calls, s.rows().length],
    [0, 0, 0, 0]);
});

test('only signed input crosses RPC, one debit and one synthetic dispatch for a shared attempt', async t => {
  const { config, auth, services, s } = await setup(t);
  const id = randomUUID();
  const binding = { analyze: t.mock.fn(req => analyzeWeb(req, structuredClone(config), services)) };
  const run = () => forwardWeb(post({ id, auth, headers: { cookie: web.cookie,
    referer: web.origin, accept: '*/*' } }), config, binding);
  const replies = await Promise.all([run(), run()]);
  assert.deepEqual(replies.map(r => r.status).sort(), [200, 409]);
  assert.equal(binding.analyze.mock.callCount(), 2);
  for (const { arguments: [req] } of binding.analyze.mock.calls) {
    assert.equal(req.url, url);
    assert.equal(req.redirect, 'manual');
    assert.deepEqual([...req.headers.keys()].sort(),
      [...Object.keys(auth), 'content-type', 'x-foliolab-attempt'].sort());
    assert.ok(req.headers.get(assertion) === auth[assertion]);
  }
  assert.deepEqual(s.rows().map(r => [r.subject, r.attempt, r.cost, r.active]), [['owner', id, 50000, 0]]);
  assert.equal(s.calls, 1);
  const [, options] = services.transport.mock.calls[0].arguments;
  const clean = output => assert.ok(!output.includes(auth[assertion]) && !output.includes(web.cookie));
  clean(JSON.stringify(options));
  for (const reply of replies) {
    clean(JSON.stringify([...reply.headers]));
    const body = await reply.text();
    clean(body);
    assert.deepEqual(JSON.parse(body), reply.ok ? cases[0].response : { version: 1, error: 'duplicate' });
  }
});

test('local workerd named RPC rechecks the assertion and shares the SQLite Gate', async t => {
  const { config, auth } = await fixture();
  const id = randomUUID();
  const estimate = await sandbox(t).services.estimate();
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
    compatibilityFlags: ['nodejs_compat', 'enable_request_signal'],
    outboundService: () => { throw new Error('Offline'); } };
  const pages = `
    import { forwardWeb } from './offline/pages.js';
    export default { async fetch(_, env) {
      const request = extra => new Request(${JSON.stringify(url)}, {
        method: 'POST', headers: { ...env.AUTH, 'x-foliolab-attempt': env.ID,
          'content-type': 'application/json', ...extra }, body: JSON.stringify(${JSON.stringify(cases[0].request)})
      });
      const denied = await env.WEB.analyze(request({ 'cf-access-jwt-assertion': 'fake' }));
      const run = async () => {
        const res = await forwardWeb(request({ cookie: 'synthetic' }), env.POLICY, env.WEB);
        await res.text();
        return res.status;
      };
      return Response.json({ denied: denied.status, pair: (await Promise.all([run(), run()])).sort() });
    } };`;
  const core = `
    import { WorkerEntrypoint } from 'cloudflare:workers';
    import { analyzeWeb } from './offline/web-entry.js';
    export { default } from './src/index.js';
    export { Gate } from './src/gate.js';
    export class WebEntry extends WorkerEntrypoint {
      analyze(request) {
        return analyzeWeb(request, this.env.POLICY, {
          gate: this.env.GATE, apiKey: 'synthetic', upperBound: () => (${JSON.stringify(estimate)}),
          transport: () => Response.json(${JSON.stringify(message(JSON.stringify(cases[0].response)))})
        });
      }
    }`;
  const mf = new Miniflare({ host: '127.0.0.1', port: 0, unsafeInspectDurableObjects: true, workers: [
    { ...local, name: 'pages', modules: [esm(pkg + 'probe.js', pages), ...modules],
      bindings: { POLICY: config, AUTH: auth, ID: id },
      serviceBindings: { WEB: { name: 'core', entrypoint: 'WebEntry' } } },
    { ...local, name: 'core', modules: [esm(pkg + 'probe.js', core), ...modules],
      bindings: { POLICY: config }, durableObjects: { GATE: { className: 'Gate', useSQLite: true } } }
  ] });
  try {
    const result = await mf.dispatchFetch('https://harness.invalid/');
    assert.deepEqual(await result.json(), { denied: 401, pair: [200, 409] });
    const db = await mf.unsafeGetDurableObjectStorage('core', 'Gate', { name: 'instance' });
    assert.deepEqual(await db.exec('SELECT subject, attempt, cost, active FROM attempts'),
      [{ subject: 'owner', attempt: id, cost: 50000, active: 0 }]);
  } finally {
    await mf.dispose();
  }
});
