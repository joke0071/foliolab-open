// Optional local probes only. All outbound services are intercepted.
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
import { onRequest } from '../platform/pages.js';
import { readAnswer } from '../../src/screenshot-preview/contract.js';
import { cases, message, post, sandbox, url, web } from './support.mjs';

const assertion = 'cf-access-jwt-assertion';
const host = new URL(url).host;
const metadata = { 'x-forwarded-proto': 'https', 'x-forwarded-for': '192.0.2.1',
  'cf-access-authenticated-user-email': 'untrusted@example.invalid' };
const singles = Object.entries(metadata).map(([name, value]) => ({ [name]: value }));
async function fixture() {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const kid = 'ephemeral';
  const config = { host, issuer: 'https://issuer.example.invalid', audience: 'pages-test',
    owner: 'synthetic-owner', jwks: { keys: [{ ...await exportJWK(publicKey), kid, alg: 'RS256' }] } };
  const now = Math.floor(Date.now() / 1000);
  const sign = (changes = {}, key = privateKey, header = { typ: 'JWT' }) => new SignJWT({
    iss: config.issuer, aud: [config.audience], type: 'app', sub: config.owner,
    iat: now, nbf: now, exp: now + 120, ...changes
  }).setProtectedHeader({ alg: 'RS256', kid, ...header }).sign(key);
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
    [403, { headers: { forwarded: 'proto=https' } }], [403, { headers: { 'x-forwarded-host': host } }],
    [403, { headers: { 'cf-access-unknown': '1' } }], [403, { headers: { 'proxy-authorization': 'fake' } }],
    ...['http', '', 'HTTPS', 'https, https'].map(value => [403, { headers: { 'x-forwarded-proto': value } }]),
    ...Object.keys(config).map(key => [key === 'jwks' ? 401 : 503, {}, { ...config, [key]: undefined }])
  ];
  for (const [run, extra] of [
    [(req, cfg) => forwardWeb(req, cfg, binding), {}],
    [(req, cfg) => forwardWeb(req, cfg, binding), metadata],
    [(req, cfg) => analyzeWeb(req, cfg, services), {}]
  ]) {
    for (const [status, { omit, ...options }, cfg = config] of checks) {
      const req = post({ auth: { ...auth, ...extra }, ...options });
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
  for (const headers of singles) {
    const req = post({ auth, headers });
    assert.equal((await analyzeWeb(req, config, services)).status, 403);
    assert.equal(req.bodyUsed, false);
  }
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
  const run = () => forwardWeb(post({ id, auth, headers: { ...metadata, cookie: web.cookie,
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
  const clean = output => {
    for (const value of [auth[assertion], web.cookie, ...Object.keys(metadata), ...Object.values(metadata)]) {
      assert.ok(!output.includes(value));
    }
  };
  clean(JSON.stringify(s.rows()));
  clean(JSON.stringify(options));
  for (const reply of replies) {
    clean(JSON.stringify([...reply.headers]));
    const body = await reply.text();
    clean(body);
    assert.deepEqual(JSON.parse(body), reply.ok ? cases[0].response : { version: 1, error: 'duplicate' });
  }
});

test('device checks are independent at Pages and RPC, with no web fallback or forwarded verdict', async t => {
  const { config, auth, services, s, reserve } = await setup(t);
  const device = { host, authorization: 'Bearer device-test' };
  const request = (headers, id) => post({ auth: device, headers, id });
  const verify = async token => {
    const verdict = await s.services.verifyDevice(token);
    return verdict && { ...verdict, subject: config.owner };
  };
  const edge = { ...config, verifyDevice: t.mock.fn(verify) };
  const core = { ...config, verifyDevice: t.mock.fn(verify) };
  const binding = { analyze: t.mock.fn((req, stop) => analyzeWeb(req, core, services, stop)) };
  const send = (req, cfg = edge) => forwardWeb(req, cfg, binding);
  for (const run of [send, (req, cfg = core) => analyzeWeb(req, cfg, services)]) {
    assert.equal((await run(request(), config)).status, 403);
    for (const headers of [...singles, { cookie: '' }, { origin: web.origin }, { [assertion]: auth[assertion] },
      { 'x-foliolab-csrf': '1' }, { 'x-internal': 'verified' }, { 'cf-access-client-id': 'fake' },
      { host: 'alias.invalid' }, { 'proxy-authorization': 'fake' }]) {
      const req = request(headers);
      assert.equal((await run(req)).status, 403);
      assert.equal(req.bodyUsed, false);
    }
  }
  assert.equal(edge.verifyDevice.mock.callCount() + core.verifyDevice.mock.callCount(), 0);
  assert.equal((await send(request({ authorization: 'Bearer unknown' }))).status, 401);
  assert.equal(binding.analyze.mock.callCount(), 0);
  assert.equal((await forwardWeb(request(), edge, {
    analyze: (req, stop) => analyzeWeb(req, config, services, stop)
  })).status, 403);
  const id = randomUUID();
  for (const [change, status] of [[{ revoked: true }, 403], [{ revoked: undefined }, 403],
    [{ subject: 'other' }, 403], [{ pairedDevice: 'other' }, 403], [{ instance: 'other' }, 403],
    [{ scope: 'other' }, 403], [{ exp: s.time / 1000 }, 401], [{ iat: s.time / 1000 - 1 }, 401]]) {
    core.verifyDevice.mock.mockImplementationOnce(async token => ({ ...await verify(token), ...change }));
    const reply = await send(request({}, id));
    assert.equal(reply.status, status);
    const [input] = binding.analyze.mock.calls.at(-1).arguments;
    assert.equal(input.bodyUsed, false);
    assert.deepEqual([...input.headers.keys()].sort(), ['authorization', 'content-type', 'host', 'x-foliolab-attempt']);
  }
  assert.deepEqual([services.upperBound.mock.callCount(), reserve.mock.callCount(), s.calls, s.rows().length],
    [0, 0, 0, 0]);
  // A lost cancellation channel may veto work, never authorize it.
  const lost = await analyzeWeb(request({}, id), core, services, () => Promise.reject(Error('offline')));
  assert.equal(lost.status, 504);
  assert.equal(reserve.mock.callCount(), 0);
  assert.equal(s.calls, 0);
  const success = await send(request({}, id));
  assert.equal(success.status, 200);
  assert.deepEqual(await success.json(), cases[0].response);
  assert.equal((await send(post({ auth, id }))).status, 409);
  assert.equal(s.calls, 1);
  assert.equal(s.rows().length, 1);
  assert.ok(!JSON.stringify(services.transport.mock.calls[0].arguments).includes('device-test'));
  assert.ok(!JSON.stringify(s.rows()).includes('device-test'));
});

test('a pending device check cannot forward after cancellation or the overall deadline', async t => {
  const s = sandbox(t);
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: s.time });
  const { config } = await fixture();
  const binding = { analyze: t.mock.fn() };
  for (const cancel of [true, false]) {
    const controller = new AbortController();
    const pending = Promise.withResolvers();
    const verifyDevice = t.mock.fn(() => pending.promise);
    const req = post({ auth: { host, authorization: 'Bearer device-test' }, signal: controller.signal });
    const result = forwardWeb(req, { ...config, verifyDevice }, binding);
    if (cancel) controller.abort();
    else t.mock.timers.tick(30_000);
    assert.equal((await result).status, 504);
    assert.equal(verifyDevice.mock.calls[0].arguments[1].aborted, true);
    pending.resolve({ ...await s.services.verifyDevice('device-test'), subject: config.owner });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(req.bodyUsed, false);
    assert.equal(binding.analyze.mock.callCount(), 0);
  }
});

function runtime() {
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
  return { pkg, esm, modules, local };
}

test('local workerd named RPC rechecks the assertion and shares the SQLite Gate', async t => {
  const { config, auth, sign } = await fixture();
  const id = randomUUID(), deviceId = randomUUID();
  const noTypHeader = await sign({}, undefined, {});
  const wrongClaim = await sign({ type: 'org' }, undefined, {});
  const estimate = await sandbox(t).services.estimate();
  const { pkg, esm, modules, local } = runtime();
  // Independent synthetic verdicts. Only the core has observed the simulated revocation.
  const device = `
    const verifier = (policy, internal) => (token, signal) => {
      if (internal && token === 'waiting') return new Promise(resolve => {
        const timer = setTimeout(() => resolve(false), 2000);
        signal.addEventListener('abort', () => { clearTimeout(timer); resolve(false); }, { once: true });
      });
      const now = Math.floor(Date.now() / 1000);
      return ['paired', 'retired', 'waiting'].includes(token) && { verified: true, subject: policy.owner,
        iat: now, exp: now + 120, instance: policy.host, scope: 'screenshots:read',
        device: token, pairedDevice: token, revoked: internal && token === 'retired' };
    };`;
  const pages = `
    import { forwardWeb } from './offline/pages.js';
    ${device}
    export default { async fetch(_, env) {
      const policy = { ...env.POLICY, verifyDevice: verifier(env.POLICY, false) };
      const request = (headers, id = env.ID, signal) => new Request(${JSON.stringify(url)}, {
        method: 'POST', signal, headers: { host: policy.host, 'x-foliolab-attempt': id,
          'content-type': 'application/json', ...headers }, body: JSON.stringify(${JSON.stringify(cases[0].request)})
      });
      const denied = await env.WEB.analyze(request({ ...env.AUTH, 'cf-access-jwt-assertion': 'fake' }));
      const run = async (headers, id) => {
        const res = await forwardWeb(request(headers, id), policy, env.WEB);
        await res.text();
        return res.status;
      };
      const web = { ...env.AUTH, cookie: 'synthetic' };
      const apk = { authorization: 'Bearer paired' };
      const pair = (await Promise.all([run(web), run(web)])).sort();
      const revoked = await run({ authorization: 'Bearer retired' }, env.DEVICE_ID);
      const wrong = await run({ ...web, 'cf-access-jwt-assertion': env.WRONG }, env.DEVICE_ID);
      // Observe the core response as well as the Pages response. Aborting just
      // the outer promise would leave the stalled internal verifier running.
      const stop = new AbortController();
      let internal;
      const cancelled = await forwardWeb(request({ authorization: 'Bearer waiting' }, env.DEVICE_ID,
        stop.signal), policy, { analyze(input, waitForStop) {
          internal = env.WEB.analyze(input, waitForStop);
          stop.abort();
          return internal;
        } });
      const stopped = [cancelled.status, (await internal).status];
      const accepted = await run(apk, env.DEVICE_ID);
      const replay = await run({ ...web, 'cf-access-jwt-assertion': env.UNTYPED }, env.DEVICE_ID);
      return Response.json({ denied: denied.status, pair, revoked, wrong, stopped, accepted, replay });
    } };`;
  const core = `
    import { WorkerEntrypoint } from 'cloudflare:workers';
    import { analyzeWeb } from './offline/web-entry.js';
    ${device}
    export { default } from './src/index.js';
    export { Gate } from './src/gate.js';
    export class WebEntry extends WorkerEntrypoint {
      analyze(request, waitForStop) {
        const policy = { ...this.env.POLICY, verifyDevice: verifier(this.env.POLICY, true) };
        return analyzeWeb(request, policy, {
          gate: this.env.GATE, apiKey: 'synthetic', upperBound: () => (${JSON.stringify(estimate)}),
          transport: () => Response.json(${JSON.stringify(message(JSON.stringify(cases[0].response)))})
        }, waitForStop);
      }
    }`;
  const mf = new Miniflare({ cf: false, host: '127.0.0.1', port: 0, unsafeInspectDurableObjects: true, workers: [
    { ...local, name: 'pages', modules: [esm(pkg + 'probe.js', pages), ...modules],
      bindings: { POLICY: config, AUTH: auth, ID: id, DEVICE_ID: deviceId, UNTYPED: noTypHeader, WRONG: wrongClaim },
      serviceBindings: { WEB: { name: 'core', entrypoint: 'WebEntry' } } },
    { ...local, name: 'core', modules: [esm(pkg + 'probe.js', core), ...modules],
      bindings: { POLICY: config }, durableObjects: { GATE: { className: 'Gate', useSQLite: true } } }
  ] });
  try {
    const result = await mf.dispatchFetch('https://harness.invalid/');
    assert.deepEqual(await result.json(), { denied: 401, pair: [200, 409],
      revoked: 403, wrong: 401, stopped: [504, 504], accepted: 200, replay: 409 });
    const db = await mf.unsafeGetDurableObjectStorage('core', 'Gate', { name: 'instance' });
    assert.deepEqual(await db.exec('SELECT subject, attempt, cost, active FROM attempts ORDER BY attempt'),
      [id, deviceId].sort().map(attempt => ({ subject: 'owner', attempt, cost: 50000, active: 0 })));
  } finally {
    await mf.dispose();
  }
});

test('unreleased Pages source stays unavailable even with plausible bindings', async t => {
  const { config, auth } = await fixture();
  const analyze = t.mock.fn();
  const env = { ...config, SCREENSHOT_WEB: { analyze }, OPENAI_API_KEY: 'synthetic' };
  const request = post({ auth });
  const res = await onRequest({ request, env });
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), { version: 1, error: 'unavailable' });
  assert.equal(request.bodyUsed, false);
  assert.equal(analyze.mock.callCount(), 0);
});

test('platform Pages → named WebEntry → SQLite Gate → synthetic Responses', async t => {
  const { config, sign, auth } = await fixture();
  const { pkg, esm, modules, local } = runtime();
  const ceiling = await sandbox(t).services.estimate();
  const approval = { validUntil: Date.now() + 120_000, access: config, ceiling };
  const platform = pkg + 'platform/';
  // Only the private data module is replaced. Load both entry points from disk.
  const sources = pins => [
    esm(platform + 'config.js'),
    esm(platform + 'approval.js', pins ? 'export default ' + JSON.stringify(pins) : undefined),
    ...modules
  ];
  // Miniflare's HTTP listener has a loopback Host. Supply synthetic Pages
  // contexts inside workerd, without rewriting the Host in the adapter.
  const pages = `
    import { onRequest } from './platform/pages.js';
    import { reply } from './src/http.js';
    export default { async fetch(_, env) {
      const post = headers => new Request(${JSON.stringify(url)}, {
        method: 'POST', headers, body: JSON.stringify(${JSON.stringify(cases[0].request)})
      });
      const results = [];
      const record = async res => {
        results.push({ status: res.status, headers: [...res.headers], text: await res.text() });
      };
      const malformed = { analyze: () => reply({ version: 1, extra: 'unexpected' }) };
      const redirect = { analyze: () => Response.redirect('https://redirect.invalid/', 307) };
      const bindings = { ...env, MALFORMED: malformed, REDIRECT: redirect };
      for (const { headers, binding } of env.REQUESTS) {
        await record(await onRequest({ request: post(headers), env: { SCREENSHOT_WEB: bindings[binding] } }));
      }
      const valid = env.REQUESTS.at(-1).headers;
      const native = { host: valid.host, authorization: 'Bearer synthetic' };
      const stop = () => new Promise(() => {});
      const direct = [
        await onRequest({ request: post(native), env }),
        await env.DIRECT.fetch(post(valid)),
        await env.SCREENSHOT_WEB.analyze(post(valid)),
        await env.SCREENSHOT_WEB.analyze(post(native), stop),
        await env.SCREENSHOT_WEB.analyze(post({ ...valid, 'cf-access-jwt-assertion': 'fake' }), stop)
      ];
      return Response.json({ results, direct: direct.map(r => r.status) });
    } };`;
  const id = randomUUID(), redirected = randomUUID();
  const app = { [assertion]: await sign({}, undefined, {}), cookie: web.cookie };
  const extra = [...singles, metadata].map(headers => ({ ...app, ...headers, 'x-foliolab-attempt': randomUUID() }));
  const checks = [
    [{ host: 'alias.invalid' }, 403, 'forbidden'],
    [{ origin: 'null' }, 403, 'forbidden'],
    [{ 'x-foliolab-csrf': '0' }, 403, 'forbidden'],
    [{ 'x-forwarded-host': host }, 403, 'forbidden'],
    [{ [assertion]: '', cookie: web.cookie }, 401, 'unauthorized'],
    [{ [assertion]: await sign({ type: 'org' }, undefined, {}) }, 401, 'unauthorized'],
    [{ [assertion]: await sign({}, undefined, { typ: 'at+jwt' }) }, 401, 'unauthorized'],
    [{ authorization: 'Bearer synthetic' }, 403, 'forbidden'],
    [{}, 403, 'forbidden', 'OTHER_OWNER'],
    ...['ABSENT', 'CLOSED', 'EXPIRED', 'NO_COST', 'OVER_LIMIT', 'NO_SECRET', 'NO_GATE',
      'NO_OWNER', 'NO_KEYS', 'MALFORMED', 'REDIRECT'].map(
      name => [{}, 503, 'unavailable', name]),
    [app, 200],
    [{}, 409, 'duplicate'],
    ...extra.flatMap(headers => [[headers, 200], [headers, 409, 'duplicate']]),
    [{ 'x-foliolab-attempt': redirected }, 502, 'upstream'],
    [{ 'x-foliolab-attempt': redirected }, 409, 'duplicate']
  ];
  const requests = checks.map(([headers, , , binding = 'SCREENSHOT_WEB']) => ({
    binding, headers: { ...auth, 'content-type': 'application/json', 'x-foliolab-attempt': id, ...headers }
  }));
  const key = randomUUID();
  let calls = 0, redirects = 0;
  const outboundService = async request => {
    calls++;
    const data = await request.json();
    if (request.url !== 'https://api.openai.com/v1/responses' || request.method !== 'POST' ||
        request.headers.get('authorization') !== 'Bearer ' + key ||
        request.headers.has('cookie') || request.headers.has(assertion) ||
        data.model !== ceiling.model || data.store !== false || data.text.format.strict !== true ||
        data.input.length !== 1 || data.input[0].content.length !== 1 ||
        data.input[0].content[0].type !== 'input_image') return new Response(null, { status: 400 });
    if (calls === 2 + extra.length) {
      redirects++;
      return Response.redirect('https://redirect.invalid/', 307);
    }
    return Response.json(message(JSON.stringify(cases[0].response)));
  };
  const core = (name, pins, overrides) => ({
    ...local, name, modules: [esm(platform + 'worker.js'), ...sources(pins)],
    bindings: { OPENAI_API_KEY: key }, outboundService,
    durableObjects: { SCREENSHOT_GATE: { className: 'Gate', useSQLite: true } }, ...overrides
  });
  const workers = [
    core('core', approval),
    core('closed', null),
    core('expired', { ...approval, validUntil: Date.now() - 1 }),
    core('no-cost', { ...approval, ceiling: null }),
    core('over-limit', { ...approval, ceiling: { ...ceiling, inputNanoUSD: 100_000 } }),
    core('no-secret', approval, { bindings: {} }),
    core('no-gate', approval, { durableObjects: {} }),
    core('no-owner', { ...approval, access: { ...config, owner: '' } }),
    core('no-keys', { ...approval, access: { ...config, jwks: { keys: [] } } }),
    core('other-owner', { ...approval, access: { ...config, owner: 'other' } })
  ];
  const serviceBindings = { DIRECT: 'core' };
  for (const { name } of workers) {
    const binding = name === 'core' ? 'SCREENSHOT_WEB' : name.toUpperCase().replaceAll('-', '_');
    serviceBindings[binding] = { name, entrypoint: 'WebEntry' };
  }
  const mf = new Miniflare({ cf: false, host: '127.0.0.1', port: 0, unsafeInspectDurableObjects: true, workers: [
    { ...local, name: 'pages', modules: [esm(pkg + 'pages-probe.js', pages), esm(platform + 'pages.js'), ...sources(approval)],
      bindings: { REQUESTS: requests }, serviceBindings },
    ...workers
  ] });
  try {
    const { results: replies, direct } = await (await mf.dispatchFetch('https://harness.invalid/')).json();
    assert.deepEqual(direct, [403, 503, 503, 403, 401]);
    assert.deepEqual(replies.map(r => r.status), checks.map(([, status]) => status));
    for (const [i, { headers, status, text }] of replies.entries()) {
      const values = new Headers(headers);
      assert.equal(values.get('cache-control'), 'no-store');
      assert.equal(values.get('referrer-policy'), 'no-referrer');
      assert.equal(values.get('x-content-type-options'), 'nosniff');
      assert.equal(values.get('set-cookie'), null);
      assert.equal(values.get('location'), null);
      assert.equal(values.get('access-control-allow-origin'), null);
      const error = checks[i][2];
      assert.deepEqual(readAnswer({ status, text }, cases[0].request.image),
        error ? { version: 1, error } : cases[0].response);
    }
    assert.deepEqual([calls, redirects], [2 + extra.length, 1]);
    const db = await mf.unsafeGetDurableObjectStorage('core', 'Gate', { name: 'instance' });
    assert.deepEqual(await db.exec('SELECT subject, attempt, cost, active FROM attempts ORDER BY attempt'),
      [id, redirected, ...extra.map(h => h['x-foliolab-attempt'])].sort()
        .map(attempt => ({ subject: 'owner', attempt, cost: 50000, active: 0 })));
  } finally {
    await mf.dispose();
  }
});
