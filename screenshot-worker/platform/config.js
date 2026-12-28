import approval from './approval.js';
import { requireThat } from '../src/http.js';

// Each service loads its own approved snapshot. Never forward a policy over RPC.
// validUntil covers the Access key snapshot AND the reviewed maximum cost, in UTC ms.
export function webConfig() {
  const { validUntil, access, ceiling } = approval ?? {};
  requireThat(Number.isSafeInteger(validUntil) && validUntil > Date.now() + 30_000);
  requireThat(ceiling?.complete === true);
  const { host, issuer, audience, owner, jwks } = access ?? {};
  requireThat(Array.isArray(jwks?.keys) && jwks.keys.length > 0 &&
    jwks.keys.every(key => key?.kty === 'RSA' && !('d' in key) && key.n && key.e));
  // Never import a device verifier, verdict or other ambient service into webChecks.
  return { policy: { host, issuer, audience, owner, jwks }, ceiling };
}
