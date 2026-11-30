// Isolated server-side preparation. No production grant is bundled.
export const CMC_ENDPOINT = 'https://pro-api.coinmarketcap.com/v3/fear-and-greed/latest';
export const SCOPE = Object.freeze({
  provider: 'CoinMarketCap', index: 'CMC Crypto Fear and Greed', product: 'FolioLab Open',
  endpoint: CMC_ENDPOINT, operations: Object.freeze(['fetch', 'process', 'cache', 'display']),
  audience: 'personal-noncommercial-end-users', distribution: 'integrated-product-only'
});

const isoMs = value => typeof value === 'string' &&
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(Date.parse(value)).toISOString().replace('.000Z', 'Z') ===
    value.replace(/\.(\d{1,2})Z$/, (_, digits) => `.${digits.padEnd(3, '0')}Z`).replace('.000Z', 'Z')
  ? Date.parse(value) : NaN;
const finite = value => typeof value === 'number' && Number.isFinite(value);
const ref = value => typeof value === 'string' && value.length >= 8 && value.length <= 1000;
const sameScope = scope => scope && Object.entries(SCOPE).every(([key, expected]) =>
  Array.isArray(expected) ? Array.isArray(scope[key]) && expected.length === scope[key].length &&
    expected.every((entry, i) => scope[key][i] === entry) : scope[key] === expected);
const recordIdentity = record => record?.schema === 1 && record?.endpoint === CMC_ENDPOINT && record?.index === SCOPE.index;

// The host must supply a TRUSTED verifier, backed by independently checked account and
// rights evidence. Schema checks below cannot establish the truth of a license.
function validGrant(grant, now) {
  return grant?.decision === 'allow' && sameScope(grant.scope) &&
    grant.access?.plan === 'Basic' && grant.access.existingAuthorizedProject === 'FolioLab Open' &&
    ref(grant.access.evidenceRef) && ref(grant.rights?.termsRef) && ref(grant.rights?.reviewRef) &&
    ref(grant.rights?.attributionText) && ref(grant.rights?.attributionURL) &&
    finite(grant.rights?.cacheMaxAgeMs) && grant.rights.cacheMaxAgeMs >= 0 &&
    Number.isFinite(isoMs(grant.validFrom)) && Number.isFinite(isoMs(grant.validUntil)) &&
    isoMs(grant.validFrom) <= now && isoMs(grant.validUntil) > now;
}

export function createMemoryCache() {
  let record = null;
  return {
    async get() { return record && structuredClone(record); },
    async set(next) { record = structuredClone(next); },
    async clear() { record = null; }
  };
}

export function createCmcSentimentAdapter({
  fetch: fetchImpl = globalThis.fetch,
  clock = () => Date.now(), cache = createMemoryCache(),
  verifyAuthorization = async () => ({ decision: 'deny' }),
  readServerKey = async () => undefined,
  freshForMs = 15 * 60_000, maxCacheAgeMs = 24 * 60 * 60_000,
  maxDataAgeMs = 48 * 60 * 60_000, futureToleranceMs = 60_000, timeoutMs = 5_000
} = {}) {
  for (const [name, value] of Object.entries({ freshForMs, maxCacheAgeMs, maxDataAgeMs, futureToleranceMs, timeoutMs })) {
    if (!finite(value) || value < 0 || (name === 'timeoutMs' && value === 0)) throw new TypeError('invalid-adapter-configuration');
  }
  let pending = null;
  let highestDataTime = -Infinity;
  const nowValue = () => { const now = clock(); if (!finite(now)) throw new Error('invalid-clock'); return now; };
  const unavailable = reason => ({ state: 'unavailable', reason, source: SCOPE.provider });
  function validRecord(record, now, grant) {
    const dataTime = isoMs(record?.dataTime), fetchedAt = isoMs(record?.fetchedAt);
    return recordIdentity(record) && finite(record?.value) && record.value >= 0 && record.value <= 100 &&
      Number.isFinite(dataTime) && Number.isFinite(fetchedAt) &&
      dataTime <= now + futureToleranceMs && fetchedAt <= now &&
      now - dataTime <= maxDataAgeMs && now - fetchedAt <= Math.min(maxCacheAgeMs, grant.rights.cacheMaxAgeMs) &&
      dataTime >= highestDataTime;
  }
  function output(state, record, grant, reason) {
    return { state, source: SCOPE.provider, index: SCOPE.index, value: record.value,
      dataTime: record.dataTime, fetchedAt: record.fetchedAt,
      attribution: { text: grant.rights.attributionText, url: grant.rights.attributionURL },
      ...(reason ? { reason } : {}) };
  }
  async function authorizedOutput(state, record, reason) {
    let grant, at;
    try {
      grant = await verifyAuthorization(SCOPE);
      at = nowValue();
    } catch { return { state: 'disabled', reason: 'authorization-unavailable', source: SCOPE.provider }; }
    if (!validGrant(grant, at)) return { state: 'disabled', reason: 'authorization-expired-or-revoked', source: SCOPE.provider };
    if (!validRecord(record, at, grant)) return unavailable('delivery-expired');
    // Do not label a value fresh after asynchronous infrastructure consumed its
    // freshness window. The next call can refresh; this call performs no retry.
    if (state === 'fresh' && at - isoMs(record.fetchedAt) > freshForMs) return unavailable('delivery-expired');
    return output(state, record, grant, reason);
  }
  async function read() {
    let now, grant;
    try {
      grant = await verifyAuthorization(SCOPE);
      now = nowValue();
      if (!validGrant(grant, now)) return { state: 'disabled', reason: 'authorization-not-established', source: SCOPE.provider };
    } catch { return { state: 'disabled', reason: 'authorization-unavailable', source: SCOPE.provider }; }
    let cached;
    try { cached = await cache.get(); } catch { return unavailable('cache-unavailable'); }
    try { now = nowValue(); } catch { return unavailable('invalid-clock'); }
    if (!validGrant(grant, now)) return { state: 'disabled', reason: 'authorization-expired-or-revoked', source: SCOPE.provider };
    // Preserve the known time floor even when the previous value aged out. This
    // rejects a regressing provider after a server restart with persisted cache.
    if (recordIdentity(cached) && finite(cached?.value) && cached.value >= 0 && cached.value <= 100 &&
      Number.isFinite(isoMs(cached.dataTime)) && Number.isFinite(isoMs(cached.fetchedAt)) &&
      isoMs(cached.dataTime) <= now + futureToleranceMs && isoMs(cached.fetchedAt) <= now) {
      highestDataTime = Math.max(highestDataTime, isoMs(cached.dataTime));
    }
    if (!validRecord(cached, now, grant)) cached = null;
    if (cached) {
      highestDataTime = Math.max(highestDataTime, isoMs(cached.dataTime));
      if (now - isoMs(cached.fetchedAt) <= freshForMs) return authorizedOutput('fresh', cached);
    }
    const controller = new AbortController();
    let timer;
    try {
      const task = (async () => {
        const key = await readServerKey();
        if (typeof key !== 'string' || !key.trim()) throw new Error('missing-key');
        if (!validGrant(grant, nowValue())) throw new Error('expired-authorization');
        const response = await fetchImpl(CMC_ENDPOINT, {
          method: 'GET', redirect: 'error', signal: controller.signal,
          headers: { Accept: 'application/json', 'X-CMC_PRO_API_KEY': key }, cache: 'no-store'
        });
        if (!response?.ok) throw new Error('provider-unavailable');
        const body = await response.json();
        const statusCode = body?.status?.error_code;
        if (statusCode !== 0 && statusCode !== '0') throw new Error('invalid-provider-status');
        const value = body?.data?.value, dataTime = body?.data?.update_time;
        const at = nowValue();
        if (!finite(value) || value < 0 || value > 100 || !Number.isFinite(isoMs(dataTime)) ||
          isoMs(dataTime) > at + futureToleranceMs || at - isoMs(dataTime) > maxDataAgeMs ||
          isoMs(dataTime) < highestDataTime) throw new Error('invalid-provider-data');
        if (!validGrant(grant, at)) throw new Error('expired-authorization');
        return { schema: 1, endpoint: CMC_ENDPOINT, index: SCOPE.index, value, dataTime, fetchedAt: new Date(at).toISOString() };
      })();
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => { controller.abort(); reject(new Error('provider-timeout')); }, timeoutMs);
      });
      const record = await Promise.race([task, timeout]);
      // Only the race winner can write: a late fetch after timeout cannot mutate cache.
      let currentGrant;
      try { currentGrant = await verifyAuthorization(SCOPE); }
      catch { return { state: 'disabled', reason: 'authorization-unavailable', source: SCOPE.provider }; }
      if (!validGrant(currentGrant, nowValue())) return { state: 'disabled', reason: 'authorization-revoked', source: SCOPE.provider };
      grant = currentGrant;
      if (!validRecord(record, nowValue(), grant)) return unavailable('delivery-expired');
      await cache.set(record);
      highestDataTime = Math.max(highestDataTime, isoMs(record.dataTime));
      return authorizedOutput('fresh', record);
    } catch {
      try {
        // Provider failure cannot bypass a permission change during the request.
        try { grant = await verifyAuthorization(SCOPE); }
        catch { return { state: 'disabled', reason: 'authorization-unavailable', source: SCOPE.provider }; }
        const at = nowValue();
        if (!validGrant(grant, at)) return { state: 'disabled', reason: 'authorization-expired-or-revoked', source: SCOPE.provider };
        return cached && validRecord(cached, at, grant) ? authorizedOutput('stale', cached, 'refresh-failed') : unavailable('refresh-failed');
      } catch { return unavailable('refresh-failed'); }
    } finally { clearTimeout(timer); }
  }
  return Object.freeze({
    // Coalesces callers of this adapter instance. Shared cache is one validated slot.
    async get() {
      if (!pending) pending = read().finally(() => { pending = null; });
      return structuredClone(await pending);
    }
  });
}
