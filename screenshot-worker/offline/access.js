import { createLocalJWKSet, jwtVerify } from 'jose';

function uniqueLocalKeys(jwks) {
  try {
    const keys = createLocalJWKSet(jwks);
    // Check the resolver's entire snapshot before JOSE filters by algorithm or use.
    const seen = new Set();
    for (const { kid } of keys.jwks().keys) {
      if (typeof kid !== 'string' || !/^[!-~]{1,512}$/.test(kid) || seen.has(kid)) return null;
      seen.add(kid);
    }
    return seen.size ? keys : null;
  } catch {
    return null;
  }
}

// For bindServer.verifyAccess only. The caller supplies a trusted snapshot of
// the team's public keys. No discovery, token-supplied key or network fallback.
export function createAccessVerifier({ issuer, audience, jwks }) {
  if (typeof issuer !== 'string' || !issuer || typeof audience !== 'string' || !audience) {
    throw new TypeError('Access policy required');
  }
  const keys = uniqueLocalKeys(jwks);
  return async function verifyAccess(token, signal) {
    if (!keys || signal.aborted) return false;
    try {
      const { payload, protectedHeader } = await jwtVerify(token, keys, {
        algorithms: ['RS256'], issuer, audience,
        requiredClaims: ['type', 'sub', 'iat', 'exp']
      });
      // Access may omit the JWT media type. The signed app claim below is still required.
      const { kid, typ } = protectedHeader;
      if (Object.hasOwn(protectedHeader, 'typ') && (typeof typ !== 'string'
        || !['jwt', 'application/jwt'].includes(typ.toLowerCase()))) return false;
      const { type, sub, iss, aud, iat, exp, nbf } = payload;
      if (signal.aborted || typeof kid !== 'string' || !kid
        || type !== 'app' || typeof sub !== 'string' || !sub
        || (Array.isArray(aud) && aud.length !== 1)
        || !Number.isSafeInteger(iat) || iat > Math.floor(Date.now() / 1000)
        || !Number.isSafeInteger(exp) || (nbf !== undefined && !Number.isSafeInteger(nbf))) return false;

      // authorize() pins this verified subject to the owner and rechecks time.
      return { verified: true, subject: sub, iss, aud: audience, iat, exp, nbf };
    } catch {
      // JOSE failures may contain claims. Never surface or log them.
      return false;
    }
  };
}
