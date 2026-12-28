import { authorize, route } from './auth.js';
import { Failure, boundedJson, reply, requireThat } from './http.js';
import { micros } from './ledger.js';
import { sanitize } from './png.js';
import { only } from './proposals.js';
import { analyze, payload } from './provider.js';

export function checkPrice(bound, request) {
  // The trusted estimator must cover the entire serialized request, including
  // image, schema and instructions. No real tariff/estimator is installed.
  requireThat(bound?.model === request.model && bound.detail === request.input[0].content[0].detail
    && bound.complete === true && bound.outputTokens === request.max_output_tokens);
  const { inputTokens, outputTokens, inputNanoUSD, outputNanoUSD } = bound;
  requireThat([inputTokens, outputTokens, inputNanoUSD, outputNanoUSD]
    .every(n => Number.isSafeInteger(n) && n > 0));
  const price = inputTokens * inputNanoUSD + outputTokens * outputNanoUSD;
  requireThat(Number.isSafeInteger(price) && price <= micros * 1000);
}

async function handle(request, services, signal, deadline) {
  const checkTime = () => requireThat(!signal.aborted && services.now() < deadline, 'timeout');
  checkTime();
  const identity = await authorize(request, services, signal);
  checkTime();
  const attempt = request.headers.get('x-foliolab-attempt')?.toLowerCase();
  requireThat(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(attempt), 'invalid');
  requireThat(services.secretReady === true && typeof services.send === 'function'
    && typeof services.ledger?.reserve === 'function' && typeof services.ledger.finish === 'function');
  const input = await boundedJson(request, signal);
  requireThat(only(input, ['version', 'image', 'png']) && input.version === 1
    && Number.isInteger(input.image) && input.image >= 1 && input.image <= 16, 'invalid');
  const body = payload(sanitize(input.png), input.image);
  checkTime();
  checkPrice(await services.estimate(body, signal), body);
  checkTime();
  const before = services.now();
  const receipt = await services.ledger.reserve(identity.subject, attempt);
  if (receipt?.error === 'duplicate' || receipt?.error === 'limited') throw new Failure(receipt.error);
  requireThat(only(receipt, ['subject', 'attempt', 'at', 'cost', 'active'])
    && receipt.subject === identity.subject && receipt.attempt === attempt
    && receipt.cost === micros && receipt.active === 1 && Number.isSafeInteger(receipt.at)
    && receipt.at >= before && receipt.at <= services.now());
  let outcome = 'not_sent';
  function dispatch(url, options) {
    // Last synchronous boundary, after serialization. Even a synchronous
    // transport exception can no longer prove the request was never sent.
    checkTime();
    const now = services.now();
    requireThat(now < identity.exp * 1000, 'unauthorized');
    requireThat(Math.floor(receipt.at / 86_400_000) === Math.floor(now / 86_400_000));
    outcome = 'attempted';
    return services.send(url, options);
  }
  try {
    checkTime();
    return await analyze(dispatch, body, input.image, signal);
  } finally {
    try {
      await services.ledger.finish(receipt, outcome);
    } catch {
      // A paid attempt must never be reported as a preflight failure.
      // No automatic repeat. An uncommitted finish keeps the slot occupied.
    }
  }
}

// Explicit composition in trusted server code only. No env lookup or network default.
export function bindServer({ host, issuer, audience, owner, apiKey, gate,
  verifyAccess, verifyDevice, upperBound, transport } = {}) {
  const policy = Object.freeze({ host, issuer, audience, owner });
  let ledger;
  try {
    ledger = gate?.getByName('instance');
  } catch {
    // Missing storage keeps the handler closed.
  }
  return createWorker({
    policy, now: Date.now, verifyAccess, verifyDevice, ledger,
    // RFC 6750 §2.1 b64token, with the existing size limit including padding.
    secretReady: typeof apiKey === 'string' && apiKey.length <= 4096 && /^[A-Za-z0-9._~+/-]+=*$/.test(apiKey)
      && [verifyAccess, verifyDevice, upperBound, transport].every(fn => typeof fn === 'function'),
    // A trusted ceiling for every allowed input. Never pass the pixels to pricing.
    estimate: (_, signal) => upperBound(signal),
    send: (url, options) => transport(url, {
      ...options, headers: { ...options.headers, Authorization: 'Bearer ' + apiKey }
    })
  });
}

// The default Worker cannot be enabled by env vars, request headers or secrets.
export function createWorker(services) {
  return {
    async fetch(request) {
      let timer, abort;
      try {
        route(request, services?.policy);
        requireThat(services);
        const deadline = services.now() + 30_000;
        const controller = new AbortController();
        const { signal } = controller;
        const stopped = new Promise((_, reject) => {
          abort = () => {
            controller.abort();
            reject(new Failure('timeout'));
          };
          request.signal.addEventListener('abort', abort, { once: true });
          timer = setTimeout(abort, 30_000);
        });
        if (request.signal.aborted) abort();
        const result = await Promise.race([handle(request, services, signal, deadline), stopped]);
        requireThat(!signal.aborted && services.now() < deadline, 'timeout');
        return reply(result);
      } catch (error) {
        return reply(error instanceof Failure ? error.message : 'unavailable');
      } finally {
        clearTimeout(timer);
        if (abort) request.signal.removeEventListener('abort', abort);
      }
    }
  };
}

export default createWorker();
