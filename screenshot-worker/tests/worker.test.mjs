import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import worker, { createWorker } from 'foliolab-screenshot-worker';
import { cases, reject, sandbox, post, native, web, message, url } from './support.mjs';

const codes = { invalid: 400, unauthorized: 401, forbidden: 403, duplicate: 409,
  too_large: 413, media: 415, limited: 429, refused: 502, incomplete: 502,
  invalid_output: 502, upstream: 502, unavailable: 503, timeout: 504 };

async function expect(response, expected) {
  const result = await response;
  assert.equal(result.headers.get('cache-control'), 'no-store');
  assert.equal(result.headers.get('access-control-allow-origin'), null);
  assert.equal(result.headers.get('location'), null);
  assert.equal(result.status, codes[expected] || 200);
  assert.deepEqual(await result.json(), typeof expected === 'string' ? { version: 1, error: expected } : expected);
}

function exercise(t) {
  const s = sandbox(t);
  const entry = createWorker(s.services);
  s.run = (options, expected = cases[0].response) => expect(entry.fetch(post(options)), expected);
  return s;
}

test('default entry ignores bindings and has no enabled endpoint', async t => {
  const s = sandbox(t);
  await expect(worker.fetch(post(), s.services), 'unavailable');
  await expect(worker.fetch(post({ target: url.replace('folio.example.invalid', 'folio.pages.dev') })), 'forbidden');
  assert.equal(s.calls, 0);
});

test('reject other authorities, paths, origins, mixed credentials and preflight before reading', async t => {
  const s = exercise(t);
  for (const target of [url + '?', url + '?a=1', url + '/', url.replace('https:', 'http:'),
    ...['other.invalid', 'alias.workers.dev', 'folio.pages.dev', 'folio.example.invalid:444',
      'folio.example.invalid.evil.invalid'].map(h => url.replace('folio.example.invalid', h))]) {
    for (const auth of [native, web]) await s.run({ target, auth }, 'forbidden');
  }
  await s.run({ method: 'OPTIONS' }, 'invalid');
  await s.run({ auth: {} }, 'unauthorized');
  await s.run({ auth: { cookie: web.cookie } }, 'unauthorized');
  await s.run({ auth: { ...web, 'cf-access-jwt-assertion': 'wrong' } }, 'unauthorized');
  await s.run({ auth: { authorization: 'Bearer wrong' } }, 'unauthorized');
  for (const headers of [{ origin: 'null' }, { origin: 'https://other.invalid' }, { host: 'alias.invalid' },
    { 'x-forwarded-host': 'alias.invalid' }, { 'cf-access-client-id': 'test' }, { 'x-foliolab-csrf': '2' }]) {
    await s.run({ headers }, 'forbidden');
  }
  for (const key of ['origin', 'x-foliolab-csrf']) {
    const auth = { ...web };
    delete auth[key];
    await s.run({ auth }, 'forbidden');
  }
  for (const [k,v] of Object.entries(web)) await s.run({ auth: native, headers: { [k]: v } }, 'forbidden');
  const req = post({ auth: {} });
  await expect(createWorker(s.services).fetch(req), 'unauthorized');
  assert.equal(req.bodyUsed, false);
  assert.equal(s.calls, 0);
  assert.deepEqual(s.rows(), []);
});

test('fail closed on unverified, misbound, expired or revoked identities', async t => {
  const s = exercise(t);
  for (const [auth, claims] of [[native, s.apk], [web, s.web]]) {
    for (const [key, value, code] of [
      ['verified', 1], ['iat', s.time / 1000 + 1], ['exp', s.time / 1000],
      ['nbf', s.time / 1000 + 1], ['subject', 'other', 'forbidden'],
      ...(auth === native ? [['iat', s.time / 1000 - 1], ['instance', 'other', 'forbidden'],
        ['device', 'B', 'forbidden'], ['revoked', true, 'forbidden'], ['revoked', undefined, 'forbidden'],
        ['scope', 'admin', 'forbidden']] : [['iss', 'other'], ['aud', 'other']])
    ]) {
      const old = claims[key];
      claims[key] = value;
      await s.run({ auth }, code || 'unauthorized');
      if (old === undefined) delete claims[key];
      else claims[key] = old;
    }
  }
  s.services.verifyDevice = async () => { throw new Error('device-test'); };
  await s.run({ auth: native }, 'unavailable');
  assert.equal(s.calls, 0);
});

test('all pinned cases over either credential path, no automatic repeat', async t => {
  const s = exercise(t);
  for (const auth of [web, native]) {
    for (const item of cases) {
      s.respond = () => {
        const data = message(JSON.stringify(item.response));
        if (item.http === 502) data.output[0].content = [{ type: 'refusal', refusal: 'private' }];
        return Response.json(data);
      };
      await s.run({ auth, data: item.request }, item.response.error || item.response);
    }
  }
  assert.equal(s.calls, cases.length * 2);
});

test('all pinned negative JSON pointers', async t => {
  const s = exercise(t);
  for (const item of reject) {
    const { request, response } = structuredClone(cases.find(c => c.id === item.id));
    const keys = item.path.slice(1).split('/');
    const key = keys.pop();
    const input = item.body === 'request';
    keys.reduce((obj,k) => obj[k], input ? request : response)[key] = item.value;
    s.respond = () => Response.json(message(JSON.stringify(response)));
    const before = s.calls;
    await s.run({ data: request }, input ? (key === 'png' ? 'media' : 'invalid') : 'invalid_output');
    assert.equal(s.calls - before, input ? 0 : 1);
  }
});

test('transport and mandatory attempt UUIDv4', async t => {
  const s = exercise(t);
  for (const id of ['', 'not-a-uuid', '00000000-4000-1000-8000-000000000000', randomUUID() + ', ' + randomUUID()]) {
    await s.run({ id }, 'invalid');
  }
  for (const headers of [{ 'content-encoding': 'gzip' }, { 'content-type': 'text/plain' },
    { 'content-type': 'application/json;charset=iso-8859-1' }]) await s.run({ headers }, 'media');
  await s.run({ body: new Uint8Array([0xff]) }, 'invalid');
  await s.run({ body: '{"version":1,"\\u0076ersion":1,"image":1,"png":"AAAA"}' }, 'invalid');
  for (const change of [{ version: 2 }, { image: 0 }, { image: 17 }, { image: 1.5 },
    { prompt: 'test' }, { url: 'https://example.invalid' }, { png: 'data:image/png;base64,AAAA' },
    { png: cases[0].request.png + '=' }, { png: 'AB==' }]) {
    await s.run({ data: { ...cases[0].request, ...change } }, 'invalid');
  }
  await s.run({ headers: { 'content-length': '2800001' } }, 'too_large');
  await s.run({ body: new ReadableStream({ start(c) {
    c.enqueue(new Uint8Array(2_800_000)); c.enqueue(new Uint8Array(1)); c.close();
  } }) }, 'too_large');
  await s.run({ data: { ...cases[0].request, png: Buffer.alloc(2_097_153).toString('base64') } }, 'too_large');
  assert.equal(s.calls, 0);
});

test('single shared gate across handlers, devices, case variants and different images', async t => {
  const s = exercise(t);
  const id = randomUUID();
  const started = Promise.withResolvers(), pending = Promise.withResolvers();
  s.respond = () => { started.resolve(); return pending.promise; };
  const first = s.run({ id });
  await started.promise;
  assert.equal(s.rows()[0].active, 1);
  assert.equal(s.rows()[0].cost, 50_000);
  const other = createWorker({ ...s.services });
  await expect(other.fetch(post({ auth: native, id: id.toUpperCase(), data: cases[1].request })), 'duplicate');
  await expect(other.fetch(post({ auth: native })), 'limited');
  pending.resolve(Response.json(message(JSON.stringify(cases[0].response))));
  await first;
  s.time += 86_399_000;
  await s.run({ id }, 'duplicate');
  s.time += 1000;
  s.respond = () => Response.json(message(JSON.stringify(cases[0].response)));
  await s.run({ id });
  assert.equal(s.calls, 2);
});

test('sliding minute survives midnight, full UTC debit and daily reset', async t => {
  const s = exercise(t);
  s.time = Date.UTC(2026, 0, 1, 23, 59, 59);
  for (let i = 0; i < 16; i++) await s.run();
  s.time += 59_000;
  await s.run({ auth: native }, 'limited');
  s.time += 1000;
  for (let i = 0; i < 16; i++) await s.run();
  s.time += 60_000;
  for (let i = 0; i < 4; i++) await s.run();
  await s.run({}, 'limited');
  assert.equal(s.calls, 36);
  s.time = Date.UTC(2026, 0, 3);
  await s.run();
});

test('missing secret, partial/expensive estimates, unavailable storage and false receipts', async t => {
  const s = exercise(t);
  const { estimate, ledger } = s.services;
  s.services.secretReady = false;
  await s.run({}, 'unavailable');
  s.services.secretReady = true;
  for (const diff of [{ complete: false }, { inputTokens: NaN }, { inputTokens: 1e6 },
    { model: 'other' }, { detail: 'low' }, { outputTokens: 1 }, { inputNanoUSD: 0 }]) {
    s.services.estimate = async () => ({ ...await estimate(), ...diff });
    await s.run({}, 'unavailable');
  }
  s.services.estimate = estimate;
  for (const result of [null, true, { ok: true }, { error: 'allowed' }]) {
    s.services.ledger = { reserve: async () => result, finish() {} };
    await s.run({}, 'unavailable');
  }
  s.services.ledger = ledger;
  ledger.storage.sync = async () => { throw new Error('unconfirmed'); };
  const id = randomUUID();
  await s.run({ id }, 'unavailable');
  ledger.storage.sync = async () => {};
  assert.equal(s.rows()[0].cost, 50_000);
  assert.equal(s.rows()[0].active, 1);
  await s.run({ id }, 'duplicate');
  assert.equal(s.calls, 0);
});

test('abort before and during processing, block late results and retain debit', async t => {
  const s = exercise(t);
  await s.run({ signal: AbortSignal.abort() }, 'timeout');
  const started = Promise.withResolvers(), pending = Promise.withResolvers();
  const controller = new AbortController();
  const id = randomUUID();
  s.respond = (_, { signal }) => { started.resolve(signal); return pending.promise; };
  const result = s.run({ id, signal: controller.signal }, 'timeout');
  const signal = await started.promise;
  controller.abort();
  await result;
  assert.equal(signal.aborted, true);
  await s.run({ id }, 'duplicate');
  pending.resolve(Response.json(message(JSON.stringify(cases[0].response))));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(s.rows()[0].cost, 50_000);
  assert.equal(s.calls, 1);
});

test('30 seconds include authorization and reservation, even when dependencies stall', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const s = exercise(t);
  const gate = Promise.withResolvers(), started = Promise.withResolvers();
  const reserve = s.services.ledger.reserve.bind(s.services.ledger);
  s.services.ledger.reserve = async (...args) => {
    const receipt = await reserve(...args);
    started.resolve();
    await gate.promise;
    return receipt;
  };
  const id = randomUUID();
  const result = s.run({ id }, 'timeout');
  await started.promise;
  t.mock.timers.tick(30_000);
  await result;
  gate.resolve();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(s.rows()[0].cost, 0);
  assert.equal(s.rows()[0].active, 0);
  await s.run({ id }, 'duplicate');
  assert.equal(s.calls, 0);
});

test('cleanup alarm only expires locks, even with no later traffic', async t => {
  const s = exercise(t);
  const { ledger } = s.services;
  await s.run();
  s.time += 1000;
  await s.run();
  s.time += 86_399_000;
  assert.equal(ledger.storage.alarmAt, s.time);
  await ledger.alarm();
  assert.equal(s.rows().length, 1);
  assert.equal(ledger.storage.alarmAt, s.time + 1000);
  s.time += 1000;
  await ledger.alarm();
  assert.deepEqual(s.rows(), []);
  assert.equal(s.calls, 2);
});

test('if completion fails, retain lock, debit and busy slot without retry', async t => {
  const s = exercise(t);
  s.services.ledger.finish = async () => { throw new Error(); };
  const id = randomUUID();
  await s.run({ id });
  await s.run({ id }, 'duplicate');
  await s.run({}, 'limited');
  assert.equal(s.calls, 1);
});

test('upstream timeout retains reservation and prevents duplicate charge', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const s = exercise(t);
  const started = Promise.withResolvers();
  const id = randomUUID();
  s.respond = (_, { signal }) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(new Error()));
    started.resolve();
  });
  const result = s.run({ id }, 'timeout');
  await started.promise;
  t.mock.timers.tick(30_000);
  await result;
  await s.run({ auth: native, id }, 'duplicate');
  assert.equal(s.calls, 1);
  assert.equal(s.rows()[0].cost, 50_000);
});

test('only a receipt for this attempt, subject, time, full cost and active slot counts', async t => {
  const s = exercise(t);
  for (const change of [{ subject: 'other' }, { attempt: randomUUID() }, { cost: 49_999 },
    { active: 0 }, { at: s.time - 1 }, { at: s.time + 1 }, { error: null }]) {
    s.services.ledger = {
      async reserve(subject, attempt) {
        return { subject, attempt, cost: 50_000, active: 1, at: s.time, ...change };
      },
      async finish() {}
    };
    await s.run({}, 'unavailable');
  }
  assert.equal(s.calls, 0);
});

test('a delayed confirmation cannot allow 17 actual starts in a rolling minute', async t => {
  const s = exercise(t);
  const { ledger } = s.services;
  const reserve = ledger.reserve.bind(ledger);
  const starts = [];
  const respond = s.respond;
  s.respond = () => { starts.push(s.time); return respond(); };
  ledger.reserve = async (...args) => {
    const receipt = await reserve(...args);
    s.time += 29_000;
    return receipt;
  };
  await s.run();
  ledger.reserve = reserve;
  s.time += 31_000; // First reservation is one minute old, but its start is not.
  for (let i = 0; i < 15; i++) await s.run();
  await s.run({ auth: native }, 'limited');
  s.time = starts[0] + 59_999;
  await s.run({}, 'limited');
  assert.equal(starts.length, 16);
  s.time += 1;
  await s.run({ auth: native });
  assert.equal(starts.length, 17);
  for (const end of starts) assert.ok(starts.filter(at => at > end - 60_000 && at <= end).length <= 16);
});

test('proven expiry before dispatch frees only the cost and keeps the duplicate lock', async t => {
  const s = exercise(t);
  const { ledger } = s.services;
  const reserve = ledger.reserve.bind(ledger);
  const id = randomUUID();
  s.web.exp = s.time / 1000 + 1;
  ledger.reserve = async (...args) => {
    const receipt = await reserve(...args);
    assert.equal(s.rows()[0].cost, 50_000);
    s.time += 1000;
    return receipt;
  };
  await s.run({ id }, 'unauthorized');
  ledger.reserve = reserve;
  assert.equal(s.calls, 0);
  assert.equal(s.rows()[0].cost, 0);
  assert.equal(s.rows()[0].active, 0);
  await s.run({ auth: native, id }, 'duplicate');
  for (let i = 0; i < 20; i++) {
    if (i % 10 === 0) s.time += 60_000;
    await s.run({ auth: native });
  }
  await s.run({ auth: native }, 'limited');
  assert.equal(s.calls, 20);
});

test('a synchronous dispatch failure is an attempt and a late release cannot refund it', async t => {
  const s = exercise(t);
  const id = randomUUID();
  s.services.send = () => { s.calls++; throw new Error('ambiguous'); };
  await s.run({ id }, 'upstream');
  const [row] = s.rows();
  assert.equal(row.cost, 50_000);
  await s.services.ledger.finish(row, 'not_sent');
  assert.equal(s.rows()[0].cost, 50_000);
  await s.run({ id }, 'duplicate');
  assert.equal(s.calls, 1);
});
