import { requireThat } from './http.js';

// Fictional, single-owner instance. No deployment configuration is accepted.
export const host = 'folio.example.invalid';
const origin = 'https://' + host;
const tenant = 'https://team.example.invalid';
const audience = 'screenshot-test';

export function route(request) {
  const { headers } = request;
  requireThat(request.url === origin + '/api/v1/screenshots'
    && (!headers.has('host') || headers.get('host') === host)
    && !headers.has('x-forwarded-host') && !headers.has('forwarded'), 'forbidden');
  requireThat(request.method === 'POST', 'invalid');
}

export async function authorize({ headers }, services, signal) {
  const assertion = 'cf-access-jwt-assertion';
  const csrf = 'x-foliolab-csrf';
  const native = headers.has('authorization');
  requireThat(!headers.has('cf-access-client-id') && !headers.has('cf-access-client-secret'), 'forbidden');
  let result;
  if (native) {
    requireThat(![assertion, 'cookie', 'origin', csrf].some(k => headers.has(k)), 'forbidden');
    const match = /^Bearer ([a-z0-9._~+/-]{1,4096}=*)$/i.exec(headers.get('authorization'));
    requireThat(match, 'unauthorized');
    result = await services.verifyDevice(match[1], signal);
  } else {
    requireThat(headers.get(assertion) && !headers.get(assertion).includes(','), 'unauthorized');
    requireThat(headers.get('origin') === origin && headers.get(csrf) === '1', 'forbidden');
    result = await services.verifyAccess(headers.get(assertion), signal);
  }

  // Only a trusted verifier can issue a verdict. Never parse caller-supplied JWT claims here.
  const now = Math.floor(services.now() / 1000);
  requireThat(result?.verified === true && Number.isSafeInteger(result.iat)
    && Number.isSafeInteger(result.exp) && result.iat <= now && now < result.exp
    && (result.nbf === undefined || (Number.isSafeInteger(result.nbf) && result.nbf <= now)), 'unauthorized');
  if (native) {
    requireThat(result.exp - result.iat <= 900, 'unauthorized');
    requireThat(result.instance === host && result.scope === 'screenshots:read'
      && typeof result.device === 'string' && result.device.length > 0
      && result.pairedDevice === result.device && result.revoked === false, 'forbidden');
  } else {
    requireThat(result.iss === tenant && result.aud === audience, 'unauthorized');
  }
  requireThat(result.subject === 'owner', 'forbidden');
  return result;
}
