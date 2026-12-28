import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import worker, { bindServer } from 'foliolab-screenshot-worker';
import { cases, native, post, sandbox, web } from './support.mjs';

const host = 'bound.example.invalid';
const origin = 'https://' + host;
const target = origin + '/api/v1/screenshots';
const session = { ...web, origin };

function setup(t) {
  const s = sandbox(t);
  t.mock.timers.enable({ apis: ['Date'], now: s.time });
  const settings = {
    host, issuer: 'https://issuer.example.invalid', audience: 'test-app', owner: 'test-user',
    apiKey: randomUUID(), verifyAccess: s.services.verifyAccess, verifyDevice: s.services.verifyDevice,
    gate: { getByName: name => name === 'instance' && s.services.ledger },
    upperBound: s.services.estimate, transport: s.services.send
  };
  Object.assign(s.web, { iss: settings.issuer, aud: settings.audience, subject: settings.owner });
  Object.assign(s.apk, { instance: host, subject: settings.owner });
  s.run = (overrides = {}, options = {}) => bindServer({ ...settings, ...overrides })
    .fetch(post({ target, auth: session, ...options }));
  return { s, settings };
}

test('server composition pins both identities, host and origin without enabling default', async t => {
  const { s, settings } = setup(t);
  assert.equal((await worker.fetch(post({ target, auth: session }), settings)).status, 403);
  for (const [changes, options, status] of [
    [{ issuer: 'https://other.invalid' }, {}, 401], [{ audience: 'other' }, {}, 401],
    [{ owner: 'other' }, {}, 403], [{ owner: 'other' }, { auth: native }, 403],
    [{ verifyAccess: () => ({ ...s.web, verified: false, iat: s.time / 1000, exp: s.time / 1000 + 1 }) }, {}, 401],
    [{}, { auth: web }, 403], [{}, { headers: { 'x-foliolab-csrf': '0' } }, 403],
    [{}, { auth: native, headers: { origin } }, 403], [{}, { target: target + '?' }, 403],
    [{}, { headers: { host: 'alias.invalid' } }, 403]
  ]) assert.equal((await s.run(changes, options)).status, status);
  s.apk.instance = 'folio.example.invalid';
  assert.equal((await s.run({}, { auth: native })).status, 403);
  assert.equal(s.calls, 0);
  assert.deepEqual(s.rows(), []);
});

test('missing server dependencies, invalid policy and unsafe price fail before dispatch', async t => {
  const { s, settings } = setup(t);
  for (const changes of [
    ...Object.keys(settings).map(key => ({ [key]: undefined })),
    { host: '*.example.invalid' }, { issuer: 'http://issuer.example.invalid' }, { apiKey: 'a\nb' },
    { gate: { getByName() { throw new Error(); } } },
    { upperBound: async () => ({ ...await s.services.estimate(), inputNanoUSD: 99999 }) }
  ]) {
    const res = await s.run(changes);
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { version: 1, error: 'unavailable' });
  }
  assert.equal(s.calls, 0);
  assert.deepEqual(s.rows(), []);
});

test('malformed provider Bearer credentials fail before reservation and dispatch', async t => {
  const { s } = setup(t);
  for (const apiKey of ['bad,key', '', ' a', 'a ', 'a b', 'a\tb', 'a\n', 'a\u007f', 'é',
    '=', 'a=b', 'a'.repeat(4096) + '=', 42, null]) {
    const res = await s.run({ apiKey });
    assert.deepEqual([res.status, s.calls, s.rows().length], [503, 0, 0]);
    assert.deepEqual(await res.json(), { version: 1, error: 'unavailable' });
  }
  assert.equal((await s.run({ apiKey: 'Test-0._~+/==' })).status, 200);
  assert.equal(s.calls, 1);
});

test('APK requires an exact valid paired identifier before reservation and dispatch', async t => {
  const { s } = setup(t);
  for (const device of [' ', '', ' A', 'A ', 'A B', 'A\tB', 'A\n', 'A\u0000B', 'A\u007f',
    'A'.repeat(513), 42, null, {}, undefined]) {
    s.apk.device = s.apk.pairedDevice = device;
    const res = await s.run({}, { auth: native });
    assert.deepEqual([res.status, s.calls, s.rows().length], [403, 0, 0]);
    assert.deepEqual(await res.json(), { version: 1, error: 'forbidden' });
  }
  s.apk.device = 'A';
  s.apk.pairedDevice = 'a';
  assert.equal((await s.run({}, { auth: native })).status, 403);
  assert.equal(s.calls, 0);
  s.apk.pairedDevice = 'A';
  assert.equal((await s.run({}, { auth: native })).status, 200);
  assert.equal(s.calls, 1);
});

test('one server credential and one reservation across separately bound Web and APK calls', async t => {
  const { s, settings } = setup(t);
  const id = randomUUID();
  const pricing = t.mock.fn(s.services.estimate);
  const transport = t.mock.fn(s.services.send);
  const responses = await Promise.all([session, native].map(auth =>
    s.run({ upperBound: pricing, transport }, { auth, id })));
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 409]);
  assert.deepEqual(await responses.find(r => r.ok).json(), cases[0].response);
  assert.equal(transport.mock.callCount(), 1);
  const [url, options] = transport.mock.calls[0].arguments;
  assert.equal(url, 'https://api.openai.com/v1/responses');
  assert.equal(options.redirect, 'error');
  assert.equal(options.cache, 'no-store');
  assert.deepEqual(options.headers, { 'Content-Type': 'application/json',
    'Accept-Encoding': 'identity', Authorization: 'Bearer ' + settings.apiKey });
  assert.equal(options.body.includes(settings.apiKey), false);
  for (const call of pricing.mock.calls) {
    assert.equal(call.arguments.length, 1);
    assert.ok(call.arguments[0] instanceof AbortSignal);
  }
  assert.deepEqual(s.rows().map(r => [r.subject, r.cost, r.attempt]), [['owner', 50000, id]]);
});
