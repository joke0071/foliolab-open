// Unregistered offline adapter. No URL fallback and no caller-supplied trust flag.
import { authorize, route } from '../src/auth.js';
import { Failure, reply, requireThat } from '../src/http.js';
import { createAccessVerifier } from './access.js';

const fields = new Set(['host', 'origin', 'cf-access-jwt-assertion', 'x-foliolab-csrf',
  'x-foliolab-attempt', 'content-type', 'content-length', 'content-encoding']);

// Each side supplies its own pinned policy and key snapshot. No identity verdict crosses RPC.
export function webChecks(request, { host, issuer, audience, owner, jwks } = {}, internal = false) {
  const policy = { host, issuer, audience, owner };
  requireThat(request instanceof Request, 'forbidden');
  route(request, policy);
  requireThat(request.headers.get('host') === host, 'forbidden');
  for (const [key] of request.headers) {
    const name = key.toLowerCase();
    if (fields.has(name)) continue;
    requireThat(!internal && !/^(?:x-|cf-access-|authorization$|proxy-authorization$)/.test(name), 'forbidden');
  }
  return { policy, now: Date.now, verifyAccess: createAccessVerifier({ issuer, audience, jwks }) };
}

export async function forwardWeb(request, config, binding) {
  try {
    const checks = webChecks(request, config);
    // Verify and forward the same snapshot. Cookies never enter the RPC request.
    const headers = new Headers();
    for (const name of fields) {
      if (request.headers.has(name)) headers.set(name, request.headers.get(name));
    }
    await authorize({ headers }, checks, request.signal);
    requireThat(!request.signal.aborted, 'timeout');
    requireThat(typeof binding?.analyze === 'function');
    const input = new Request(request.url, { method: request.method, headers, body: request.body,
      duplex: 'half', redirect: 'manual', signal: request.signal });
    return await binding.analyze(input);
  } catch (error) {
    return reply(error instanceof Failure ? error.message : 'unavailable');
  }
}
