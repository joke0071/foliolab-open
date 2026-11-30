import test from 'node:test';
import assert from 'node:assert/strict';
import { createCmcSentimentAdapter, createMemoryCache, CMC_ENDPOINT, SCOPE } from './cmc-sentiment.mjs';

const START = Date.parse('2026-11-28T22:00:00Z');
const iso = ms => new Date(ms).toISOString();
const secret = 'synthetic-server-secret-never-return';
// These receipts and bodies are SYNTHETIC tests, never real licensing/data evidence.
function grant(now = START) {
  return { decision: 'allow', scope: structuredClone(SCOPE),
    access: { plan: 'Basic', existingAuthorizedProject: 'FolioLab Open', evidenceRef: 'test-only-account-evidence' },
    rights: { termsRef: 'test-only-terms-ref', reviewRef: 'test-only-rights-review',
      attributionText: 'CoinMarketCap (synthetic test)', attributionURL: 'https://coinmarketcap.com/', cacheMaxAgeMs: 86_400_000 },
    validFrom: iso(now - 1000), validUntil: iso(now + 864_000_000) };
}
function response(value = 42, time = START - 1000) {
  return { ok: true, json: async () => ({ status: { error_code: 0 }, data: { value, update_time: iso(time) } }) };
}
function harness(overrides = {}) {
  let now = START, calls = 0;
  const requests = [];
  const cache = createMemoryCache();
  const adapter = createCmcSentimentAdapter({ clock: () => now, cache,
    verifyAuthorization: async () => grant(), readServerKey: async () => secret,
    fetch: async (...args) => { calls++; requests.push(args); return response(); }, ...overrides });
  return { adapter, cache, requests, setNow: time => { now = time; }, get calls() { return calls; } };
}

test('default and boolean-only access/rights fail closed before fetching, key or cache', async () => {
  for (const authorization of [undefined, async () => ({ access: true, rights: true }), async () => { throw Error(secret); }]) {
    let touched = 0;
    const adapter = createCmcSentimentAdapter({ clock: () => START,
      ...(authorization ? { verifyAuthorization: authorization } : {}),
      fetch: async () => { touched++; }, readServerKey: async () => { touched++; }, cache: { get: async () => { touched++; } } });
    assert.equal((await adapter.get()).state, 'disabled');
    assert.equal(touched, 0);
  }
});

test('bound scope, evidence, valid contract period and access are mandatory', async () => {
  const mutations = [g => { g.scope.endpoint = 'https://evil.invalid'; }, g => { g.scope.operations.pop(); },
    g => { g.access.plan = 'Personal'; }, g => { g.access.evidenceRef = ''; },
    g => { g.rights.reviewRef = ''; }, g => { g.rights.termsRef = ''; },
    g => { g.rights.attributionText = ''; }, g => { g.validUntil = iso(START); },
    g => { g.validFrom = iso(START + 1); }];
  for (const mutate of mutations) {
    const g = grant(); mutate(g);
    const h = harness({ verifyAuthorization: async () => g });
    assert.equal((await h.adapter.get()).state, 'disabled'); assert.equal(h.calls, 0);
  }
});

test('success fixes origin/path, refuses redirects, separates timestamps and hides key', async () => {
  const h = harness();
  const result = await h.adapter.get();
  assert.equal(result.state, 'fresh'); assert.equal(result.value, 42);
  assert.equal(result.dataTime, iso(START - 1000)); assert.equal(result.fetchedAt, iso(START));
  const [url, options] = h.requests[0];
  assert.equal(url, CMC_ENDPOINT); assert.equal(options.redirect, 'error');
  assert.equal(options.headers['X-CMC_PRO_API_KEY'], secret);
  assert.equal(JSON.stringify(result).includes(secret), false);
  assert.equal(result.attribution.text, grant().rights.attributionText);
});

test('documented feed envelope accepts exact numeric or string zero only', async () => {
  for (const code of [0, '0', null, false, '', '00', '500', 500]) {
    const h = harness({ fetch: async () => ({
      ok: true,
      json: async () => ({ status: { error_code: code }, data: { value: 42, update_time: iso(START) } })
    }) });
    const result = await h.adapter.get();
    if (code === 0 || code === '0') {
      assert.equal(result.state, 'fresh');
      assert.equal(result.value, 42);
    } else {
      assert.equal(result.state, 'unavailable');
      assert.equal(await h.cache.get(), null);
    }
  }
});

test('one slot, concurrent coalescing and cloned results prevent repeated work or mutation', async () => {
  const h = harness();
  const [first, second] = await Promise.all([h.adapter.get(), h.adapter.get()]);
  first.value = 100; second.attribution.text = 'changed';
  const third = await h.adapter.get();
  assert.equal(h.calls, 1); assert.equal(third.value, 42);
  assert.equal(third.attribution.text, grant().rights.attributionText);
});

test('successful boundary values 0 and 100 are preserved', async () => {
  for (const value of [0, 100]) {
    const h = harness({ fetch: async () => response(value) });
    assert.equal((await h.adapter.get()).value, value);
  }
});

test('bad values, timestamps, error envelopes and JSON fail without data', async () => {
  const invalid = [response(-1), response(101), response('42'), response(NaN), response(null),
    response(50, START + 60_001), response(50, START - 172_800_001),
    { ok: true, json: async () => ({ status: { error_code: 0 }, data: { value: 50, update_time: '2026-02-30T00:00:00Z' } }) },
    { ok: true, json: async () => ({ status: { error_code: 0, timestamp: iso(START) }, data: { value: 50 } }) },
    { ok: true, json: async () => ({ status: { error_code: 500 }, data: { value: 50, update_time: iso(START) } }) },
    { ok: true, json: async () => { throw Error(secret); } }];
  for (const result of invalid) {
    let calls = 0;
    const h = harness({ fetch: async () => { calls++; return result; } });
    const actual = await h.adapter.get();
    assert.equal(actual.state, 'unavailable'); assert.equal('value' in actual, false);
    assert.equal(JSON.stringify(actual).includes(secret), false); assert.equal(calls, 1);
    assert.equal(await h.cache.get(), null);
  }
});

test('HTTP 429/500 each make one attempt, preserve stale data within permitted age', async () => {
  for (const status of [429, 500]) {
    let calls = 0, failure = false;
    const h = harness({ fetch: async () => { calls++; return failure ? { ok: false, status, json: () => { throw Error('must-not-parse'); } } : response(); } });
    await h.adapter.get(); failure = true; h.setNow(START + 1_000_000);
    const stale = await h.adapter.get();
    assert.equal(stale.state, 'stale'); assert.equal(stale.value, 42); assert.equal(calls, 2);
    assert.equal(stale.fetchedAt, iso(START));
    h.setNow(START + 86_400_001);
    assert.equal((await h.adapter.get()).state, 'unavailable'); assert.equal(calls, 3);
  }
});

test('license cache limit beats adapter cache limit', async () => {
  let fails = false;
  const g = grant(); g.rights.cacheMaxAgeMs = 10_000;
  const h = harness({ freshForMs: 5000, verifyAuthorization: async () => g,
    fetch: async () => fails ? { ok: false, status: 500 } : response() });
  await h.adapter.get(); fails = true; h.setNow(START + 10_001);
  assert.equal((await h.adapter.get()).state, 'unavailable');
});

test('regressing time rejected; previous value retained, including aged persistent cache', async () => {
  let next = response();
  const h = harness({ freshForMs: 0, fetch: async () => next });
  await h.adapter.get(); h.setNow(START + 1); next = response(60, START - 1001);
  assert.equal((await h.adapter.get()).state, 'stale'); assert.equal((await h.cache.get()).value, 42);
  const persisted = createCmcSentimentAdapter({ cache: h.cache, clock: () => START + 86_400_001,
    verifyAuthorization: async () => grant(), readServerKey: async () => secret, fetch: async () => next });
  assert.equal((await persisted.get()).state, 'unavailable');
});

test('authorization checked for cached values and again before storing fetched data', async () => {
  let allowed = true;
  const h = harness({ verifyAuthorization: async () => allowed ? grant() : { decision: 'deny' } });
  await h.adapter.get(); allowed = false;
  const result = await h.adapter.get(); assert.equal(result.state, 'disabled'); assert.equal('value' in result, false);
  const revoking = harness({ verifyAuthorization: async () => allowed ? grant() : { decision: 'deny' },
    fetch: async () => { allowed = false; return response(); } });
  allowed = true;
  assert.equal((await revoking.adapter.get()).state, 'disabled'); assert.equal(await revoking.cache.get(), null);
});

test('timeout bounds fetch and body reads; ignores late result without cache write or retry', async () => {
  for (const phase of ['fetch', 'json']) {
    let calls = 0, release;
    const delayed = new Promise(resolve => { release = resolve; });
    const h = harness({ timeoutMs: 15, fetch: async (_url, options) => {
      calls++;
      if (phase === 'fetch') { await delayed; assert.equal(options.signal.aborted, true); return response(); }
      return { ok: true, json: async () => { await delayed; return { status: { error_code: 0 }, data: { value: 42, update_time: iso(START) } }; } };
    } });
    assert.equal((await h.adapter.get()).state, 'unavailable');
    release(); await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(await h.cache.get(), null); assert.equal(calls, 1);
  }
});

test('secrets from fetch/key/cache failures never surface; absent key never fetches', async () => {
  for (const overrides of [
    { readServerKey: async () => { throw Error(secret); } },
    { readServerKey: async () => undefined },
    { fetch: async () => { throw Error(secret); } },
    { cache: { get: async () => { throw Error(secret); } } }
  ]) {
    const h = harness(overrides), result = await h.adapter.get();
    assert.equal(result.state, 'unavailable'); assert.equal(JSON.stringify(result).includes(secret), false);
    if (!overrides.fetch) assert.equal(h.calls, 0);
  }
});

test('expired grant cannot serve stale result after a long request', async () => {
  const g = grant(); g.validUntil = iso(START + 10);
  const h = harness({ verifyAuthorization: async () => g, fetch: async () => { h.setNow(START + 11); throw Error(secret); } });
  const result = await h.adapter.get(); assert.equal(result.state, 'disabled'); assert.equal('value' in result, false);
});

test('cache identity prevents reuse of another index or an unversioned record', async () => {
  for (const record of [
    { value: 50, dataTime: iso(START), fetchedAt: iso(START) },
    { schema: 1, endpoint: 'https://other.invalid', index: SCOPE.index, value: 50, dataTime: iso(START), fetchedAt: iso(START) }
  ]) {
    const h = harness({ fetch: async () => ({ ok: false, status: 500 }) });
    await h.cache.set(record);
    assert.equal((await h.adapter.get()).state, 'unavailable');
  }
});

test('verifier outage or revocation during refresh cannot disclose a cached value', async () => {
  for (const kind of ['outage', 'revoked']) {
    let phase = 'allowed';
    const h = harness({ freshForMs: 0, verifyAuthorization: async () => {
      if (phase === 'outage') throw Error(secret);
      return phase === 'revoked' ? { decision: 'deny' } : grant();
    }, fetch: async () => {
      if (phase === 'refresh') { phase = kind; throw Error('provider-failure'); }
      return response();
    } });
    await h.adapter.get(); h.setNow(START + 1); phase = 'refresh';
    const result = await h.adapter.get();
    assert.equal(result.state, 'disabled'); assert.equal('value' in result, false);
  }
});

test('authorization expiry during deferred verifier, cache read/write or final verification hides the value', async () => {
  for (const phase of ['verifier', 'cache-get', 'cache-set', 'final-verifier']) {
    let now = START, release, entered;
    const deferred = new Promise(resolve => { release = resolve; });
    const waiting = new Promise(resolve => { entered = resolve; });
    const g = grant(); g.validUntil = iso(START + 10);
    const memory = createMemoryCache();
    await memory.set({ schema: 1, endpoint: CMC_ENDPOINT, index: SCOPE.index,
      value: 42, dataTime: iso(START), fetchedAt: iso(START) });
    let verifies = 0, calls = 0;
    const adapter = createCmcSentimentAdapter({ clock: () => now, readServerKey: async () => secret,
      verifyAuthorization: async () => {
        verifies++;
        if ((phase === 'verifier' && verifies === 1) || (phase === 'final-verifier' && verifies === 2)) {
          entered(); await deferred;
        }
        return g;
      },
      freshForMs: phase === 'cache-set' ? 0 : 900_000,
      cache: {
        async get() {
          if (phase === 'cache-get') { entered(); await deferred; }
          return phase === 'cache-set' ? null : memory.get();
        },
        async set(record) {
          if (phase === 'cache-set') { entered(); await deferred; }
          await memory.set(record);
        }
      },
      fetch: async () => { calls++; return response(); }
    });
    const pending = adapter.get(); await waiting;
    now = START + 11; release();
    const result = await pending;
    assert.equal(result.state, 'disabled', phase);
    assert.equal('value' in result, false, phase);
    assert.equal(JSON.stringify(result).includes(secret), false);
    assert.equal(calls, phase === 'cache-set' ? 1 : 0, phase);
  }
});

test('revocation during cache read and freshness expiry during output verification fail closed', async () => {
  for (const phase of ['revoke', 'freshness']) {
    let now = START, revoked = false, checks = 0;
    const record = { schema: 1, endpoint: CMC_ENDPOINT, index: SCOPE.index,
      value: 42, dataTime: iso(START), fetchedAt: iso(START) };
    const adapter = createCmcSentimentAdapter({ clock: () => now, freshForMs: 10,
      verifyAuthorization: async () => {
        checks++;
        if (phase === 'freshness' && checks === 2) now = START + 11;
        return revoked ? { decision: 'deny' } : grant();
      },
      cache: { async get() { if (phase === 'revoke') revoked = true; return record; } },
      fetch: async () => { assert.fail('no request expected'); }
    });
    const result = await adapter.get();
    assert.equal(result.state, phase === 'revoke' ? 'disabled' : 'unavailable');
    assert.equal('value' in result, false);
  }
});
