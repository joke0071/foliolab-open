// Unregistered offline adapter. No URL fallback and no caller-supplied trust flag.
import { authorize, route } from '../src/auth.js';
import { Failure, reply, requireThat } from '../src/http.js';
import { createAccessVerifier } from './access.js';

const common = ['host', 'x-foliolab-attempt', 'content-type', 'content-length', 'content-encoding'];
const webFields = new Set([...common, 'origin', 'cf-access-jwt-assertion', 'x-foliolab-csrf']);
const deviceFields = new Set([...common, 'authorization']);

// Each side supplies its own pinned policy and verifiers. No identity verdict crosses RPC.
export function webChecks(request, { host, issuer, audience, owner, jwks, verifyDevice } = {}, internal = false) {
  const policy = { host, issuer, audience, owner };
  requireThat(request instanceof Request, 'forbidden');
  route(request, policy);
  requireThat(request.headers.get('host') === host, 'forbidden');
  const native = request.headers.has('authorization');
  // Web-only unless the trusted local harness supplies a separate device verifier.
  if (native) requireThat(typeof verifyDevice === 'function', 'forbidden');
  const fields = native ? deviceFields : webFields;
  for (const [key] of request.headers) {
    const name = key.toLowerCase();
    if (fields.has(name)) continue;
    // Never turn a mixed request into a valid device request by dropping headers.
    requireThat(!native && !internal, 'forbidden');
    // Untrusted edge metadata stays outside webFields and never crosses RPC.
    if (name === 'x-forwarded-for' || name === 'cf-access-authenticated-user-email') continue;
    if (name === 'x-forwarded-proto' && request.headers.get(name) === 'https') continue;
    requireThat(!/^(?:x-|cf-access-|authorization$|proxy-authorization$)/.test(name), 'forbidden');
  }
  return { policy, now: Date.now, verifyDevice: native ? verifyDevice : () => false,
    verifyAccess: createAccessVerifier({ issuer, audience, jwks }) };
}

export async function forwardWeb(request, config, binding) {
  let timer, abort, release;
  try {
    const checks = webChecks(request, config);
    // Verify and forward the same snapshot. Cookies never enter the RPC request.
    const headers = new Headers();
    for (const name of request.headers.has('authorization') ? deviceFields : webFields) {
      if (request.headers.has(name)) headers.set(name, request.headers.get(name));
    }
    // Bound the entire exchange, including a stalled verifier before the core starts.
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
    async function forward() {
      requireThat(!signal.aborted, 'timeout');
      await authorize({ headers }, checks, signal);
      requireThat(!signal.aborted, 'timeout');
      requireThat(typeof binding?.analyze === 'function');
      const input = new Request(request.url, { method: request.method, headers, body: request.body,
        duplex: 'half', redirect: 'manual', signal });
      // A cloned Request alone does not reliably propagate a later abort over
      // local RPC. The callback carries no data and settles on exit, even on timeout.
      const ended = new Promise(resolve => { release = resolve; });
      return binding.analyze(input, () => ended);
    }
    return await Promise.race([forward(), stopped]);
  } catch (error) {
    return reply(error instanceof Failure ? error.message : 'unavailable');
  } finally {
    release?.();
    clearTimeout(timer);
    if (abort) request.signal.removeEventListener('abort', abort);
  }
}
