import { requireThat } from './http.js';

// The unbound handler and the original offline harness use only this test policy.
export const host = 'folio.example.invalid';
const testPolicy = {
  host, issuer: 'https://team.example.invalid', audience: 'screenshot-test', owner: 'owner'
};

const dns = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const identifier = value => typeof value === 'string' && /^[!-~]{1,512}$/.test(value);

export function route(request, { host, issuer, audience, owner } = testPolicy) {
  requireThat(typeof host === 'string' && host.length <= 253 && dns.test(host)
    && typeof issuer === 'string' && issuer.startsWith('https://') && issuer.length <= 261
    && dns.test(issuer.slice(8)) && identifier(audience) && identifier(owner));
  const { headers } = request;
  requireThat(request.url === 'https://' + host + '/api/v1/screenshots'
    && (!headers.has('host') || headers.get('host') === host)
    && !headers.has('x-forwarded-host') && !headers.has('forwarded'), 'forbidden');
  requireThat(request.method === 'POST', 'invalid');
}

export async function authorize({ headers }, services, signal) {
  const { host, issuer, audience, owner } = services.policy ?? testPolicy;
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
    requireThat(headers.get('origin') === 'https://' + host && headers.get(csrf) === '1', 'forbidden');
    result = await services.verifyAccess(headers.get(assertion), signal);
  }

  // Only a trusted verifier can issue a verdict. Never parse caller-supplied JWT claims here.
  const now = Math.floor(services.now() / 1000);
  requireThat(result?.verified === true && Number.isSafeInteger(result.iat)
    && Number.isSafeInteger(result.exp) && result.iat <= now && now < result.exp
    && (result.nbf === undefined || (Number.isSafeInteger(result.nbf) && result.nbf <= now)), 'unauthorized');
  if (native) {
    requireThat(result.exp - result.iat <= 900, 'unauthorized');
    const { device, pairedDevice } = result;
    requireThat(result.instance === host && result.scope === 'screenshots:read'
      && identifier(device) && pairedDevice === device && result.revoked === false, 'forbidden');
  } else {
    requireThat(result.iss === issuer && result.aud === audience, 'unauthorized');
  }
  requireThat(result.subject === owner, 'forbidden');
  // Keep the verified identifier out of the single-owner ledger.
  return { subject: 'owner', exp: result.exp };
}
