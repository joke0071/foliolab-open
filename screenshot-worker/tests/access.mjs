// Optional, like tests/workerd.mjs. Only generated keys and in-memory services.
// npm install --no-save --ignore-scripts --no-audit --no-fund jose@6.3.1
// node --test tests/access.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import worker, { bindServer } from 'foliolab-screenshot-worker';
import { createAccessVerifier } from '../offline/access.js';
import { forwardWeb } from '../offline/pages.js';
import { analyzeWeb } from '../offline/web-entry.js';
import { post, sandbox, web } from './support.mjs';

const policy = {
  issuer: 'https://team.example.invalid', audience: 'test-app',
  host: 'folio.example.invalid', owner: 'test-owner'
};
const assertion = 'cf-access-jwt-assertion';
const now = Date.UTC(2026, 0, 1, 12) / 1000;
const claims = { type: 'app', sub: policy.owner, iss: policy.issuer, aud: [policy.audience],
  iat: now, nbf: now, exp: now + 60 };

async function key(kid) {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...await exportJWK(publicKey), kid, alg: 'RS256', use: 'sig' };
  const sign = (changes = {}, header = {}) => new SignJWT({ ...claims, ...changes })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT', kid, ...header }).sign(privateKey);
  return { jwk, sign };
}
const [current, previous] = await Promise.all([key('current'), key('previous')]);

function setup(t, keys = [current.jwk]) {
  const s = sandbox(t);
  t.mock.timers.enable({ apis: ['Date'], now: now * 1000 });
  const network = t.mock.method(globalThis, 'fetch', () => { throw new Error('offline'); });
  const reserve = t.mock.method(s.services.ledger, 'reserve');
  const settings = { ...policy, apiKey: 'synthetic', gate: { getByName: () => s.services.ledger },
    verifyAccess: createAccessVerifier({ ...policy, jwks: { keys } }),
    verifyDevice: t.mock.fn(() => false), upperBound: t.mock.fn(s.services.estimate),
    transport: s.services.send };
  const handler = bindServer(settings);
  const request = (token, headers) => post({ auth: { ...web, [assertion]: token }, headers });
  async function reject(req, status) {
    const res = await handler.fetch(req);
    assert.deepEqual({ status: res.status, bodyUsed: req.bodyUsed, estimates: settings.upperBound.mock.callCount(),
      reservations: reserve.mock.callCount(), rows: s.rows().length, transports: s.calls },
    { status, bodyUsed: false, estimates: 0, reservations: 0, rows: 0, transports: 0 });
    assert.deepEqual(await res.json(), { version: 1, error: status === 401 ? 'unauthorized' : 'forbidden' });
  }
  t.after(() => {
    assert.equal(network.mock.callCount(), 0);
    assert.equal(settings.verifyDevice.mock.callCount(), 0);
  });
  return { s, handler, request, settings, reject };
}

test('signed app assertions use the pinned current or previous key and keep the default closed', async t => {
  const { s, handler, request, settings } = setup(t, [current.jwk, previous.jwk]);
  const token = await current.sign({ email: 'unused@example.invalid', custom: { device: 'unused' } });
  assert.deepEqual(await settings.verifyAccess(token, new AbortController().signal), {
    verified: true, subject: policy.owner, iss: policy.issuer, aud: policy.audience,
    iat: now, exp: now + 60, nbf: now
  });
  assert.equal((await worker.fetch(request(token), settings)).status, 503);
  assert.equal((await handler.fetch(request(token))).status, 200);
  assert.equal((await handler.fetch(request(await previous.sign()))).status, 200);
  assert.deepEqual(s.rows().map(row => row.subject), ['owner', 'owner']);
});

test('Pages and the internal entry independently verify signed app assertions without typ', async t => {
  const { s, settings } = setup(t);
  const config = { ...policy, jwks: { keys: [current.jwk] } };
  const token = await current.sign({}, { typ: undefined });
  const auth = { host: policy.host, origin: web.origin, 'x-foliolab-csrf': '1', [assertion]: token };
  const run = internal => forwardWeb(post({ auth }), config, {
    analyze: req => analyzeWeb(req, internal, settings)
  });
  assert.equal((await run({ ...config, owner: 'other' })).status, 403);
  assert.equal((await run({ ...config, audience: 'other' })).status, 401);
  assert.equal(s.calls, 0);
  assert.equal(s.rows().length, 0);
  assert.equal((await run(structuredClone(config))).status, 200);
  assert.equal(s.calls, 1);
  assert.equal(s.rows().length, 1);
});

test('an explicit typ must still identify a JWT', async t => {
  const { request, reject, settings } = setup(t);
  for (const typ of ['jwt', 'application/JWT', 'Application/jWt']) {
    const result = await settings.verifyAccess(await current.sign({}, { typ }), new AbortController().signal);
    assert.equal(result.verified, true);
  }
  for (const typ of [null, '', 'JWT ', 'at+jwt', 'application/at+jwt', false, 1, [], {}]) {
    await reject(request(await current.sign({}, { typ })), 401);
  }
});

test('a removed, missing, unknown or mismatched key cannot authorize even with the expected claims', async t => {
  const { request, reject } = setup(t);
  const [header, payload, signature] = (await current.sign()).split('.');
  const badSignature = (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1);
  const unsigned = Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'none', kid: 'current' })).toString('base64url');
  for (const token of ['opaque-test', [header, payload, badSignature].join('.'), unsigned + '.' + payload + '.',
    await previous.sign(), await previous.sign({}, { typ: undefined, kid: 'current' }),
    await current.sign({}, { kid: undefined }),
    await current.sign({}, { kid: 'unknown' }), await previous.sign({}, { kid: 'current', jwk: previous.jwk }),
    await current.sign({}, { typ: 'other' })]) await reject(request(token), 401);
});

test('ambiguous key selection and cancelled verification fail closed', async t => {
  const { request, reject } = setup(t, [current.jwk, { ...previous.jwk, kid: 'current' }]);
  const token = await current.sign();
  await reject(request(token), 401);
  const verify = createAccessVerifier({ ...policy, jwks: { keys: [current.jwk] } });
  assert.equal(await verify(token, AbortSignal.abort()), false);
});

for (const [reason, extra] of [
  ['same kid across RS256 and RS384', [{ ...previous.jwk, kid: 'current', alg: 'RS384' }]],
  ['duplicate unrelated kid', [previous.jwk, { ...previous.jwk, alg: 'RS384' }]],
  ['missing kid', [{ ...previous.jwk, kid: undefined }]],
  ['empty kid', [{ ...previous.jwk, kid: '' }]],
  ['blank kid', [{ ...previous.jwk, kid: ' ' }]],
  ['non-string kid', [{ ...previous.jwk, kid: 42 }]]
]) {
  test('reject the entire key snapshot before reading the body for ' + reason, async t => {
    const { request, reject } = setup(t, [current.jwk, ...extra]);
    await reject(request(await current.sign()), 401);
  });
}

test('signed but misbound, non-user or expired assertions fail before reading the body', async t => {
  const { request, reject } = setup(t);
  for (const header of [{}, { typ: undefined }]) {
    for (const change of [{ iss: 'https://other.invalid' }, { aud: ['other'] },
      { aud: [policy.audience, 'other'] }, { type: 'org' }, { type: undefined }, { sub: '' }, { sub: undefined },
      { exp: now }, { exp: undefined }, { iat: undefined }, { iat: now + 1 }, { nbf: now + 1 }]) {
      await reject(request(await current.sign(change, header)), 401);
    }
    await reject(request(await current.sign({ sub: 'other-user' }, header)), 403);
  }
});

test('a signed assertion does not bypass host, web or separate device requirements', async t => {
  const { request, reject } = setup(t);
  const token = await current.sign();
  for (const headers of [{ host: 'alias.invalid' }, { origin: 'https://alias.invalid' },
    { 'x-foliolab-csrf': '0' }]) await reject(request(token, headers), 403);
  await reject(post({ auth: { [assertion]: token } }), 403);
  await reject(post({ auth: { [assertion]: token, authorization: 'Bearer device-test' } }), 403);
});
